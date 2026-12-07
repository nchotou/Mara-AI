import { flushSpeakable, splitSpeakable } from '../../shared/sentences.ts';
import type { Message, ToolExecutionRecord, TurnEvent, TurnRequest } from '../../shared/types.ts';
import { ApiError } from '../lib/api.ts';
import type { TurnStreamOptions } from '../lib/api.ts';

/**
 * Sends one turn at a time and turns its event stream into callbacks. Sentences
 * are handed over as soon as they are complete, so speech can start before the
 * reply has finished arriving.
 */

export const BUSY_RETRY_MS = 150;
export const BUSY_RETRIES = 12;

export interface TurnHandlers {
  onUserSaved(message: Message): void;
  onDelta(text: string): void;
  onToolEvent?(execution: ToolExecutionRecord): void;
  /** A complete, speakable piece of the reply. */
  onSentence(sentence: string): void;
  onReplySaved(message: Message): void;
  onFailed(error: string): void;
  /** The turn is over, whether it worked or not. Not called for an aborted turn. */
  onSettled(): void;
}

export interface TurnRunner {
  /** True while a turn has been sent and its stream has not closed. */
  readonly inFlight: boolean;
  run(body: TurnRequest, handlers: TurnHandlers): void;
  /** Drops the turn in flight. None of its handlers are called again. */
  abort(): void;
}

export type StreamTurn = (body: TurnRequest, options: TurnStreamOptions) => Promise<void>;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function createTurnRunner(streamTurn: StreamTurn): TurnRunner {
  let current: AbortController | null = null;

  /** The server refuses a turn while it is still storing a reply that was just cut off. */
  const streamWithRetry = async (controller: AbortController, body: TurnRequest, onEvent: (event: TurnEvent) => void): Promise<void> => {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await streamTurn(body, { signal: controller.signal, onEvent });
      } catch (error) {
        const busy = error instanceof ApiError && error.code === 'busy';
        if (!busy || attempt >= BUSY_RETRIES || current !== controller) throw error;
        await sleep(BUSY_RETRY_MS);
      }
    }
  };

  const follow = async (controller: AbortController, body: TurnRequest, handlers: TurnHandlers): Promise<void> => {
    let unspoken = '';
    let finished = false;
    const onEvent = (event: TurnEvent): void => {
      if (current !== controller) return;
      if (event.type === 'user') return handlers.onUserSaved(event.message);
      if (event.type === 'tool_event') return handlers.onToolEvent?.(event.execution);
      if (event.type === 'delta') {
        handlers.onDelta(event.text);
        const { sentences, rest } = splitSpeakable(unspoken + event.text);
        unspoken = rest;
        return sentences.forEach(handlers.onSentence);
      }
      finished = true;
      if (event.type === 'error') return handlers.onFailed(event.error);
      flushSpeakable(unspoken).forEach(handlers.onSentence);
      unspoken = '';
      handlers.onReplySaved(event.message);
    };

    try {
      await streamWithRetry(controller, body, onEvent);
      // A stream that closes without saying how it ended was cut off on the way.
      if (current === controller && !finished) handlers.onFailed('network');
    } catch (error) {
      // Anything that is not an API failure is a fault in this page, not in the connection.
      if (current === controller) handlers.onFailed(error instanceof ApiError ? error.code : 'client_error');
    }
    if (current !== controller) return;
    current = null;
    handlers.onSettled();
  };

  return {
    get inFlight() {
      return current !== null;
    },
    run(body, handlers) {
      current?.abort();
      const controller = new AbortController();
      current = controller;
      void follow(controller, body, handlers);
    },
    abort() {
      current?.abort();
      current = null;
    },
  };
}
