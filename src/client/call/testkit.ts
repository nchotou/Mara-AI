import { getPersona } from '../../shared/personas.ts';
import type { CameraFrame, ConversationDetail, InterruptedTurn, Message, TurnEvent, TurnRequest } from '../../shared/types.ts';
import type { TurnStreamOptions } from '../lib/api.ts';
import { createCallEngine } from './engine.ts';
import type { CallEngine, EngineDeps } from './engine.ts';
import type { RecognizerEvents, SpeakerEvents } from './ports.ts';

/** Scripted stand-ins for the browser and the server, for driving the engine in tests. */

export const CONVERSATION_ID = 'c0000000-0000-4000-8000-000000000001';
export const MARA = getPersona('mara');

export function message(role: Message['role'], text: string, id: string = `m-${text.length}-${role}`): Message {
  return { id, conversationId: CONVERSATION_ID, role, text, createdAt: 0, interrupted: false };
}

export function conversationWith(messages: Message[]): ConversationDetail {
  return {
    id: CONVERSATION_ID,
    personaId: 'mara',
    title: 'New conversation',
    status: 'live',
    shared: false,
    createdAt: 0,
    endedAt: null,
    messageCount: messages.length,
    messages,
    isOwner: true,
  };
}

export interface TurnCall {
  body: TurnRequest;
  signal: AbortSignal | undefined;
  emit(event: TurnEvent): void;
  /** Closes the stream normally. */
  finish(): void;
  fail(error: unknown): void;
}

export interface Rig {
  engine: CallEngine;
  /** Sentences handed to the speaker and not yet started. */
  queue: string[];
  turns: TurnCall[];
  counts: { cancels: number; ends: number };
  /** What each hang-up told the server about a reply that was cut short. */
  endCalls: Array<InterruptedTurn | undefined>;
  recognizer: { running: boolean };
  /** Starts the next queued sentence; `audible` is false when the browser has no voice for it. */
  begin(audible?: boolean): string | undefined;
  /** Ends the sentence being spoken. */
  finish(): void;
  /** Speaks everything queued, start to finish. */
  playAll(): void;
  boundary(charIndex: number): void;
  interim(text: string): void;
  hear(text: string): void;
  problem(problem: 'blocked' | 'network'): void;
  phase(): string;
  texts(): string[];
}

export interface RigOptions extends Partial<EngineDeps> {
  supported?: boolean;
  frame?: CameraFrame | null;
  /** Errors thrown by successive stream attempts before one is accepted. */
  rejections?: unknown[];
  endFails?: boolean;
  /** The server's answer to a hang-up is held back until this settles. */
  endWaitsFor?: Promise<void>;
}

export function createRig(options: RigOptions = {}): Rig {
  const queue: string[] = [];
  const turns: TurnCall[] = [];
  const counts = { cancels: 0, ends: 0 };
  const endCalls: Array<InterruptedTurn | undefined> = [];
  const recognizerState = { running: false };
  const rejections = [...(options.rejections ?? [])];
  const wiring: { speaker?: SpeakerEvents; recognizer?: RecognizerEvents } = {};
  let ids = 0;

  const streamTurn = (_id: string, body: TurnRequest, { signal, onEvent }: TurnStreamOptions): Promise<void> => {
    if (rejections.length > 0) return Promise.reject(rejections.shift());
    return new Promise<void>((resolve, reject) => {
      turns.push({ body, signal, emit: onEvent, finish: resolve, fail: reject });
    });
  };

  const engine = createCallEngine({
    conversation: conversationWith([message('assistant', MARA.greeting, 'greeting')]),
    persona: MARA,
    sessionMinutes: 10,
    micMuted: false,
    cameraOn: false,
    voiceInterrupt: true,
    captureFrame: () => options.frame ?? null,
    newId: () => `local-${(ids += 1)}`,
    ...options,
    api: {
      streamTurn,
      endConversation: async (_id, interrupted) => {
        counts.ends += 1;
        endCalls.push(interrupted);
        if (options.endWaitsFor) await options.endWaitsFor;
        if (options.endFails) throw new Error('offline');
        return conversationWith([]);
      },
    },
    createSpeaker(events) {
      wiring.speaker = events;
      return {
        speak: (sentence) => void queue.push(sentence),
        cancel() {
          counts.cancels += 1;
          queue.length = 0;
        },
      };
    },
    createRecognizer(events) {
      wiring.recognizer = events;
      return {
        supported: options.supported ?? true,
        start: () => void (recognizerState.running = true),
        stop: () => void (recognizerState.running = false),
      };
    },
  });

  const begin = (audible: boolean = true): string | undefined => {
    const sentence = queue.shift();
    if (sentence !== undefined) wiring.speaker?.onSentenceStart(sentence, audible);
    return sentence;
  };
  const finish = (): void => wiring.speaker?.onSentenceEnd();

  return {
    engine,
    queue,
    turns,
    counts,
    endCalls,
    recognizer: recognizerState,
    begin,
    finish,
    playAll() {
      while (begin() !== undefined) finish();
    },
    boundary: (charIndex) => wiring.speaker?.onBoundary(charIndex),
    interim: (text) => wiring.recognizer?.onInterim(text),
    hear: (text) => wiring.recognizer?.onFinal(text),
    problem: (problem) => wiring.recognizer?.onProblem(problem),
    phase: () => engine.getState().phase,
    texts: () => engine.getState().transcript.map((entry) => entry.text),
  };
}
