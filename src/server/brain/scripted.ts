import type { BuiltInPersonaId } from '../../shared/types.ts';
import type { Brain, BrainTurn } from './types.ts';

/**
 * A small rule-based stand-in so the whole product works with no model
 * credentials. It reflects and asks; it does not pretend to know things.
 */

export const DEMO_NOTE = 'Heads up, I am running in demo mode without a language model, so I can only reflect what you say back to you.';

interface PersonaLines {
  hello: string;
  identity: string;
  cannotAnswer: string;
  tooShort: string[];
  feeling: string[];
  reflect: string[];
}

const LINES: Readonly<Record<BuiltInPersonaId, PersonaLines>> = {
  mara: {
    hello: 'Hey you. I am glad you are here. What has your day been like so far?',
    identity: 'I am Mara, an AI persona, not a person. Right now I am in demo mode, so I listen and reflect more than I answer.',
    cannotAnswer: 'Honestly, I cannot answer that properly in demo mode. Connect a language model and ask me again. In the meantime, what made you curious about it?',
    tooShort: ['Go on, I am listening.', 'Say a little more about that?', 'Okay. And then what?'],
    feeling: ['That sounds like a lot to be carrying. What is the heaviest part of it?', 'I hear that. When did it start feeling that way?'],
    reflect: [
      'So, {phrase}. What is the part of that you keep coming back to?',
      'Huh, {phrase}. Tell me how you ended up there.',
      'I like that. {Phrase}. What would you want to happen next?',
    ],
  },
  idris: {
    hello: 'Hello. It is good to have you here. What would you like to spend this time on?',
    identity: 'I am Idris, an AI persona, not a person. I am in demo mode at the moment, so I reflect rather than advise.',
    cannotAnswer: 'I cannot answer that well in demo mode. With a language model connected, I could. For now, tell me what sits behind the question.',
    tooShort: ['Take your time. What else is there?', 'Say more, when you are ready.', 'I am with you. Keep going.'],
    feeling: ['That is worth slowing down for. Where do you notice it most?', 'Thank you for saying that plainly. What do you need right now?'],
    reflect: [
      'What I hear is this: {phrase}. Is that the heart of it?',
      'You said {phrase}. What makes that matter to you?',
      'Let us stay with that. {Phrase}. What would a good outcome look like?',
    ],
  },
};

const GREETING = /^(hi|hey|hello|yo|good (morning|afternoon|evening))\b/i;
const IDENTITY = /\b(who are you|what are you|are you (an? )?(ai|robot|bot|human|person|real))\b/i;
const QUESTION = /\?\s*$|^(what|why|how|when|where|who|which|can|could|do|does|did|is|are|will|would|should)\b/i;
const FEELING = /\b(tired|exhausted|stressed|anxious|nervous|worried|sad|lonely|angry|upset|overwhelmed|scared|afraid|burn(ed|t) out)\b/i;
const MAX_PHRASE_WORDS = 12;
/** A Map, so that a word like "constructor" finds nothing rather than something inherited. */
const PRONOUN_SWAPS: ReadonlyMap<string, string> = new Map([
  ['i', 'you'],
  ["i'm", 'you are'],
  ['im', 'you are'],
  ['my', 'your'],
  ['me', 'you'],
  ['mine', 'yours'],
  ['am', 'are'],
  ["i've", 'you have'],
  ["i'd", 'you would'],
  ["i'll", 'you will'],
]);

function pick(options: readonly string[], seed: number): string {
  return options[seed % options.length]!;
}

/** Turns "I think my job..." into "you think your job..." for reflecting back. */
export function mirrorPhrase(text: string): string {
  const firstClause = text.replace(/\s+/g, ' ').trim().split(/[.!?;]/)[0] ?? '';
  const words = firstClause.split(' ').slice(0, MAX_PHRASE_WORDS);
  const swapped = words.map((word) => {
    const bare = word.toLowerCase().replace(/[^a-z']/g, '');
    return PRONOUN_SWAPS.get(bare) ?? word.replace(/[,:]+$/, '');
  });
  return lowerFirst(swapped.join(' ').trim());
}

const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);
const upperFirst = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** `{phrase}` sits inside a sentence; `{Phrase}` opens one. */
function fillPhrase(template: string, phrase: string): string {
  return template.replace('{phrase}', phrase).replace('{Phrase}', upperFirst(phrase));
}

function linesFor(turn: Pick<BrainTurn, 'persona'>): PersonaLines {
  if (turn.persona.id === 'mara' || turn.persona.id === 'idris') return LINES[turn.persona.id];
  return {
    ...LINES.mara,
    identity: `I am ${turn.persona.name}, an AI persona, not a person. Right now I am in demo mode, so I listen and reflect more than I answer.`,
  };
}

export function scriptedReply(turn: Pick<BrainTurn, 'persona' | 'userText' | 'history'>): string {
  const lines = linesFor(turn);
  const text = turn.userText.trim();
  const priorUserTurns = turn.history.filter((entry) => entry.role === 'user').length;
  const prefix = priorUserTurns === 0 ? `${DEMO_NOTE} ` : '';

  if (IDENTITY.test(text)) return lines.identity;
  if (GREETING.test(text) && text.split(/\s+/).length <= 4) return `${prefix}${lines.hello}`;
  if (FEELING.test(text)) return `${prefix}${pick(lines.feeling, priorUserTurns)}`;
  if (QUESTION.test(text)) return lines.cannotAnswer;
  if (text.split(/\s+/).length < 4) return `${prefix}${pick(lines.tooShort, priorUserTurns)}`;

  const phrase = mirrorPhrase(text);
  return `${prefix}${fillPhrase(pick(lines.reflect, priorUserTurns), phrase)}`;
}

export interface ScriptedBrainOptions {
  /** Pause between words, to mimic a streaming model. */
  wordDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  note?: string;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function createScriptedBrain(options: ScriptedBrainOptions = {}): Brain {
  const wordDelayMs = options.wordDelayMs ?? 30;
  const sleep = options.sleep ?? defaultSleep;
  const note = options.note ?? 'Demo brain: scripted replies, no language model.';

  return {
    status: () => ({ provider: 'scripted', label: 'Demo', model: null, sees: false, destination: null, note }),
    async *reply(turn) {
      const words = scriptedReply(turn).split(' ');
      for (const [index, word] of words.entries()) {
        if (turn.signal.aborted) return;
        yield index === 0 ? word : ` ${word}`;
        if (wordDelayMs > 0) await sleep(wordDelayMs);
      }
    },
  };
}
