/**
 * Splits streamed text into speakable chunks so speech can start before the
 * whole reply has arrived.
 */

export interface SplitResult {
  /** Complete chunks, ready to speak, in order. */
  sentences: string[];
  /** Trailing text that may still grow. */
  rest: string;
}

const SENTENCE_END = /([.!?…]+["')\]]*)(\s+)/g;
const CLAUSE_BREAK = /([,;:—–])(\s+)/g;
const ABBREVIATIONS = new Set(['mr', 'mrs', 'ms', 'dr', 'st', 'vs', 'etc', 'e.g', 'i.e', 'prof', 'sr', 'jr']);

/** A reply with no sentence end is cut at a clause once it gets this long. */
export const LONG_CLAUSE_CHARS = 140;

/** An initial, as in "J. Lee". "I" is left out: it ends sentences far more often than it starts a name. */
const INITIAL = /^[A-HJ-Z]$/;
/** The whole chunk is a list marker such as "2.", which belongs with the item after it. */
const LIST_NUMBER = /^\d{1,2}\.$/;

/** Whether the full stop closing `text` belongs to its last word rather than ending a sentence. */
function endsMidSentence(text: string): boolean {
  const chunk = text.trim();
  const lastWord = chunk.split(/\s+/).at(-1) ?? '';
  const bare = lastWord.replace(/[.!?…"')\]]+$/, '');
  return ABBREVIATIONS.has(bare.toLowerCase()) || INITIAL.test(bare) || LIST_NUMBER.test(chunk);
}

function splitAtSentenceEnds(buffer: string): SplitResult {
  const sentences: string[] = [];
  let start = 0;
  for (const match of buffer.matchAll(SENTENCE_END)) {
    const end = match.index + match[1]!.length;
    const candidate = buffer.slice(start, end);
    const isSingleDot = match[1]!.startsWith('.') && !match[1]!.startsWith('..');
    if (isSingleDot && endsMidSentence(candidate)) continue;
    if (candidate.trim()) sentences.push(candidate.trim());
    start = end + match[2]!.length;
  }
  return { sentences, rest: buffer.slice(start) };
}

function splitLongClause(buffer: string): SplitResult {
  if (buffer.length < LONG_CLAUSE_CHARS) return { sentences: [], rest: buffer };
  let cut = -1;
  let resume = -1;
  for (const match of buffer.matchAll(CLAUSE_BREAK)) {
    cut = match.index + match[1]!.length;
    resume = cut + match[2]!.length;
  }
  if (cut < 40) return { sentences: [], rest: buffer };
  return { sentences: [buffer.slice(0, cut).trim()], rest: buffer.slice(resume) };
}

/** Returns the chunks that are complete in `buffer` and the unfinished tail. */
export function splitSpeakable(buffer: string): SplitResult {
  const bySentence = splitAtSentenceEnds(buffer);
  if (bySentence.sentences.length > 0) return bySentence;
  return splitLongClause(buffer);
}

/** Flushes whatever is left once the stream has ended. */
export function flushSpeakable(buffer: string): string[] {
  const { sentences, rest } = splitAtSentenceEnds(`${buffer} `);
  const tail = rest.trim();
  return tail ? [...sentences, tail] : sentences;
}
