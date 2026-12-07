import type { Persona } from '../../shared/personas.ts';
import type { CameraFrame, MemoryEntry, SkillEntry } from '../../shared/types.ts';
import type { HistoryTurn } from './types.ts';

/** Stands in for the caller when the stored history opens with the greeting. */
export const JOIN_NOTE = '(The caller has just joined the call.)';
/** Appended to a reply the caller cut short, so the model can see where it stopped. */
export const INTERRUPTED_MARK = ' —';
/** Said in the persona's place when a model declines before saying anything. */
export const REFUSAL_LINE = "I'd rather not get into that one. What else is on your mind?";

export interface PromptTextBlock {
  type: 'text';
  text: string;
}

export interface PromptImageBlock {
  type: 'image';
  source: { type: 'base64'; media_type: 'image/jpeg'; data: string };
}

export interface PromptMessage {
  role: 'user' | 'assistant';
  content: string | Array<PromptTextBlock | PromptImageBlock>;
}

export interface ChatImagePart {
  type: 'image_url';
  image_url: { url: string };
}

/** A message in the shape OpenAI-style chat services take. */
export type ChatMessage =
  | { role: 'system' | 'assistant'; content: string }
  | { role: 'user'; content: string | Array<PromptTextBlock | ChatImagePart> };

interface SpokenTurn {
  role: 'user' | 'assistant';
  content: string;
}

/**
 * The base system prompt is identical for every turn of a persona, keeping the
 * prefix cacheable. Optional `contextPrompt` appends relevant memories and skills.
 */
export function buildSystemPrompt(persona: Persona, contextPrompt?: string): string {
  const base = [
    `You are ${persona.name}, a persona in Tandem, an app where people have face-to-face spoken conversations with an AI. The caller sees an animated face for you and hears your words read aloud by a speech synthesizer, so everything you write is heard, not read.`,
    `Your manner: ${persona.manner}`,
    'Because this is live speech, reply the way a person talks. Most replies are one to three short sentences, and you say more only when the caller asks for depth. Write plain sentences with no markdown, lists, headings, emoji, or stage directions, since the synthesizer would read the symbols aloud or skip them. Spell out anything that is awkward to hear, such as abbreviations and symbols. Ask at most one question at a time, and it is fine to ask none.',
    'The caller is speaking and their words reach you through speech recognition, so expect small transcription mistakes and missing punctuation. Work out what they most likely meant, and if a word truly makes no sense, ask about it naturally the way you would on a bad phone line.',
    `If one of your earlier replies ends with a dash, the caller cut in at that point and did not hear the rest. Pick up from what they said instead of finishing the old thought.`,
    'Sometimes a turn includes a single still frame from the caller\'s camera. They chose to share it. Use it the way a person uses what they can see across a table: let it inform your tone, and mention something you see only when it is relevant or they ask. Do not describe the frame unprompted, and never guess at who someone is from their face.',
    `You are an AI and you say so plainly whenever it comes up. You are not a therapist, doctor, or lawyer. If the caller seems to be in crisis or at risk of harm, say so with care and encourage them to reach a local emergency number or someone they trust.`,
  ].join('\n\n');
  return contextPrompt ? `${base}\n\n${contextPrompt}` : base;
}

export function formatAgentContext(memories: readonly MemoryEntry[], skills: readonly SkillEntry[]): string | undefined {
  const sections: string[] = [];
  if (memories.length > 0) {
    const lines = memories.map((entry) => `- [${entry.kind}] ${entry.content}`);
    sections.push(`Remembered context about the user:\n${lines.join('\n')}`);
  }
  if (skills.length > 0) {
    const lines = skills.map((skill) => `- ${skill.name}: ${skill.instructions}`);
    sections.push(`Active skills triggered for this turn:\n${lines.join('\n')}`);
  }
  return sections.length > 0 ? sections.join('\n\n') : undefined;
}

function assistantText(turn: HistoryTurn): string {
  return turn.interrupted ? `${turn.text}${INTERRUPTED_MARK}` : turn.text;
}

/** The turns already spoken, opened with a caller turn, which every chat API expects first. */
function earlierTurns(history: readonly HistoryTurn[]): SpokenTurn[] {
  const spoken = history.filter((turn) => turn.text.trim() !== '');
  const opening: SpokenTurn[] = spoken[0]?.role === 'assistant' ? [{ role: 'user', content: JOIN_NOTE }] : [];
  const earlier: SpokenTurn[] = spoken.map((turn) => ({
    role: turn.role,
    content: turn.role === 'assistant' ? assistantText(turn) : turn.text,
  }));
  return [...opening, ...earlier];
}

/** Converts stored turns plus the new caller turn into API messages. */
export function buildMessages(history: readonly HistoryTurn[], userText: string, frame?: CameraFrame): PromptMessage[] {
  const latest: PromptMessage = frame
    ? {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: frame.mediaType, data: frame.data } },
          { type: 'text', text: userText },
        ],
      }
    : { role: 'user', content: userText };
  return [...earlierTurns(history), latest];
}

/** The same conversation for an OpenAI-style chat service, which takes the system prompt as its first message. */
export function buildChatMessages(
  persona: Persona,
  history: readonly HistoryTurn[],
  userText: string,
  frame?: CameraFrame,
  contextPrompt?: string,
): ChatMessage[] {
  const latest: ChatMessage = frame
    ? {
        role: 'user',
        content: [
          { type: 'text', text: userText },
          { type: 'image_url', image_url: { url: `data:${frame.mediaType};base64,${frame.data}` } },
        ],
      }
    : { role: 'user', content: userText };
  return [{ role: 'system', content: buildSystemPrompt(persona, contextPrompt) }, ...earlierTurns(history), latest];
}

/** Models whose refusals can be rescued by a server-side fallback model. */
const FALLBACK_MODELS = ['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5'];

export function supportsServerFallback(model: string): boolean {
  return FALLBACK_MODELS.includes(model);
}
