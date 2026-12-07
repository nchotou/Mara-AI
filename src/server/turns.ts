import { agentToPersona, DEFAULT_PERSONA_ID, getPersona, isPersonaId } from '../shared/personas.ts';
import type { Persona } from '../shared/personas.ts';
import { deriveTitle, UNTITLED } from '../shared/title.ts';
import { LIMITS } from '../shared/types.ts';
import type { Message, TurnEvent } from '../shared/types.ts';
import type { AgentRepo } from './agentsRepo.ts';
import type { BillingRepo } from './billing/billingRepo.ts';
import { formatAgentContext } from './brain/prompt.ts';
import type { Brain, HistoryTurn } from './brain/types.ts';
import { describeError } from './logger.ts';
import type { Logger } from './logger.ts';
import type { MemoryRepo } from './memoryRepo.ts';
import type { ConversationRecord, ConversationRepo } from './repo.ts';
import type { TurnBody } from './schemas.ts';
import type { SkillRepo } from './skillsRepo.ts';
import { extractToolDirectives } from './tools/executor.ts';
import type { ToolSystem } from './tools/executor.ts';
import { isSpokenKillCommand } from './tools/killSwitch.ts';

export interface TurnDeps {
  repo: ConversationRepo;
  agents?: AgentRepo;
  memories?: MemoryRepo;
  skills?: SkillRepo;
  tools?: ToolSystem;
  billing?: BillingRepo;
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

function resolveConversationAgent(deps: TurnDeps, conversation: ConversationRecord): { persona: Persona; maxTier: 0 | 1 | 2 | 3 } {
  const custom = deps.agents?.findForOwner(conversation.ownerId, conversation.personaId);
  if (custom) return { persona: agentToPersona(custom), maxTier: custom.maxAutonomyTier };
  const persona = isPersonaId(conversation.personaId) ? getPersona(conversation.personaId) : getPersona(DEFAULT_PERSONA_ID);
  return { persona, maxTier: 1 };
}

/** Streams the persona's reply to `send` and stores what was produced. */
export async function streamReply(deps: TurnDeps, input: ReplyInput, send: SendTurnEvent): Promise<void> {
  const { conversation, prepared, body, signal } = input;
  const savePartial = (text: string): void => {
    if (text) deps.repo.addMessage({ conversationId: conversation.id, role: 'assistant', text, interrupted: true });
  };

  await send({ type: 'user', message: prepared.userMessage });

  if (deps.tools && isSpokenKillCommand(body.text)) {
    const status = deps.tools.killSwitch.trigger(conversation.ownerId, 'voice_command');
    const confirmText = `Emergency stop activated. Halted ${status.abortedCount} pending or running actions.`;
    await send({ type: 'delta', text: confirmText });
    const message = deps.repo.addMessage({ conversationId: conversation.id, role: 'assistant', text: confirmText });
    await send({ type: 'done', message });
    return;
  }

  let reply = '';
  const { persona, maxTier } = resolveConversationAgent(deps, conversation);
  try {
    const memories = deps.memories?.retrieveRelevant(conversation.ownerId, conversation.personaId, body.text) ?? [];
    const skills = deps.skills?.matchForTurn(conversation.ownerId, conversation.personaId, body.text) ?? [];
    const contextPrompt = formatAgentContext(memories, skills);
    const deltas = deps.brain.reply({
      persona,
      history: prepared.history,
      userText: body.text,
      frame: body.frame,
      ...(contextPrompt ? { contextPrompt } : {}),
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

  if (deps.tools) {
    const { calls } = extractToolDirectives(text);
    for (const call of calls) {
      try {
        const execution = await deps.tools.executor.requestExecution({
          ownerId: conversation.ownerId,
          agentId: conversation.personaId,
          agentMaxTier: maxTier,
          conversationId: conversation.id,
          channel: 'voice',
          toolName: call.toolName,
          rawArgs: call.args,
        });
        await send({ type: 'tool_event', execution });
      } catch (error) {
        deps.logger.warn('Tool directive rejected', { conversationId: conversation.id, toolName: call.toolName, error: describeError(error) });
      }
    }
  }

  deps.billing?.recordUsage(conversation.ownerId, 'llm_turns', 1, { conversationId: conversation.id });
  const message = deps.repo.addMessage({ conversationId: conversation.id, role: 'assistant', text });
  await send({ type: 'done', message });
}
