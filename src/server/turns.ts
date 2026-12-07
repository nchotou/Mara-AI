import { getPersona } from '../shared/personas.ts';
import { deriveTitle, UNTITLED } from '../shared/title.ts';
import { LIMITS } from '../shared/types.ts';
import type { Message, TurnEvent } from '../shared/types.ts';
import type { Brain, HistoryTurn } from './brain/types.ts';
import { describeError } from './logger.ts';
import type { Logger } from './logger.ts';
import type { ConversationRecord, ConversationRepo } from './repo.ts';
import type { TurnBody } from './schemas.ts';

export interface TurnDeps {
  repo: ConversationRepo;
  brain: Brain;
  logger: Logger;
}

export interface PreparedTurn {
  userMessage: Message;
  /** Turns before this one, already trimmed to what the model is given. */
  history: HistoryTurn[];
}

export type SendTurnEvent = (event: TurnEvent) => Promise<void>;

function toHistoryTurn(message: Message): HistoryTurn {
  return { role: message.role, text: message.text, interrupted: message.interrupted };
}

/**
 * Records the caller's turn. If they cut the last reply short, that reply is
 * first trimmed to what they heard, so the stored transcript and the model's
 * view of the call both match what was actually said aloud.
 */
export function prepareTurn(repo: ConversationRepo, conversation: ConversationRecord, body: TurnBody): PreparedTurn {
  if (body.interrupted) repo.truncateLastAssistant(conversation.id, body.interrupted.heardText);
  const history = repo.listMessages(conversation.id).slice(-LIMITS.historyTurns).map(toHistoryTurn);
  const userMessage = repo.addMessage({ conversationId: conversation.id, role: 'user', text: body.text });
  if (conversation.title === UNTITLED) repo.update(conversation.id, { title: deriveTitle(body.text) });
  return { userMessage, history };
}

export interface ReplyInput {
  conversation: ConversationRecord;
  prepared: PreparedTurn;
  body: TurnBody;
  signal: AbortSignal;
}

/** Streams the persona's reply to `send` and stores what was produced. */
export async function streamReply(deps: TurnDeps, input: ReplyInput, send: SendTurnEvent): Promise<void> {
  const { conversation, prepared, body, signal } = input;
  const savePartial = (text: string): void => {
    if (text) deps.repo.addMessage({ conversationId: conversation.id, role: 'assistant', text, interrupted: true });
  };

  await send({ type: 'user', message: prepared.userMessage });
  let reply = '';
  try {
    const deltas = deps.brain.reply({
      persona: getPersona(conversation.personaId),
      history: prepared.history,
      userText: body.text,
      frame: body.frame,
      signal,
    });
    for await (const delta of deltas) {
      if (signal.aborted) break;
      reply += delta;
      await send({ type: 'delta', text: delta });
    }
  } catch (error) {
    deps.logger.error('Reply failed', { conversationId: conversation.id, error: describeError(error) });
    savePartial(reply.trim());
    await send({ type: 'error', error: 'reply_failed' });
    return;
  }

  const text = reply.trim();
  if (signal.aborted) {
    // The caller left mid-reply; keep what had been produced so the transcript is honest.
    savePartial(text);
    return;
  }
  if (!text) {
    await send({ type: 'error', error: 'no_reply' });
    return;
  }
  const message = deps.repo.addMessage({ conversationId: conversation.id, role: 'assistant', text });
  await send({ type: 'done', message });
}
