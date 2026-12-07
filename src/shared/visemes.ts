/**
 * Approximate lip-sync. Speech synthesis gives no audio signal to analyse, so
 * mouth shapes are derived from the text and laid out on an estimated timeline.
 * Word-boundary events, when the voice emits them, re-anchor the timeline.
 */

export type VisemeName = 'rest' | 'closed' | 'open' | 'wide' | 'round' | 'teeth';

export interface MouthShape {
  /** Jaw opening, 0 closed to 1 fully open. */
  open: number;
  /** Lip spread, 0 pursed to 1 stretched. */
  wide: number;
}

export interface VisemeFrame {
  atMs: number;
  viseme: VisemeName;
}

export interface WordSpan {
  charIndex: number;
  startMs: number;
  endMs: number;
}

export interface VisemeTimeline {
  frames: VisemeFrame[];
  words: WordSpan[];
  durationMs: number;
}

export const MOUTH_SHAPES: Readonly<Record<VisemeName, MouthShape>> = {
  rest: { open: 0.04, wide: 0.5 },
  closed: { open: 0, wide: 0.45 },
  open: { open: 0.9, wide: 0.55 },
  wide: { open: 0.4, wide: 0.92 },
  round: { open: 0.5, wide: 0.12 },
  teeth: { open: 0.2, wide: 0.7 },
};

/** Average speaking pace at rate 1. */
const MS_PER_SYLLABLE = 185;
const WORD_GAP_MS = 55;
const PAUSE_MS: Readonly<Record<string, number>> = { ',': 160, ';': 200, ':': 200, '.': 320, '!': 320, '?': 340, '…': 380 };

const LETTER_VISEMES: ReadonlyArray<[RegExp, VisemeName]> = [
  [/[mbp]/, 'closed'],
  [/[a]/, 'open'],
  [/[ei]/, 'wide'],
  [/[ouw]/, 'round'],
  [/[fvszctdnlrkgjxyhq]/, 'teeth'],
];

function visemeForLetter(letter: string): VisemeName | null {
  for (const [pattern, viseme] of LETTER_VISEMES) {
    if (pattern.test(letter)) return viseme;
  }
  return null;
}

/** Mouth shapes for one word, with repeats collapsed. */
export function wordToVisemes(word: string): VisemeName[] {
  const shapes: VisemeName[] = [];
  for (const letter of word.toLowerCase()) {
    const viseme = visemeForLetter(letter);
    if (viseme && shapes.at(-1) !== viseme) shapes.push(viseme);
  }
  return shapes.length > 0 ? shapes : ['rest'];
}

export function countSyllables(word: string): number {
  const groups = word.toLowerCase().match(/[aeiouy]+/g);
  return Math.max(1, groups?.length ?? 1);
}

export function buildVisemeTimeline(text: string, rate = 1): VisemeTimeline {
  const safeRate = Math.min(3, Math.max(0.3, rate));
  const frames: VisemeFrame[] = [];
  const words: WordSpan[] = [];
  let cursorMs = 0;

  for (const match of text.matchAll(/[\p{L}\p{N}']+|[,;:.!?…]/gu)) {
    const token = match[0];
    const pause = PAUSE_MS[token];
    if (pause !== undefined) {
      frames.push({ atMs: cursorMs, viseme: 'rest' });
      cursorMs += pause / safeRate;
      continue;
    }
    const visemes = wordToVisemes(token);
    const wordMs = (countSyllables(token) * MS_PER_SYLLABLE) / safeRate;
    const stepMs = wordMs / visemes.length;
    visemes.forEach((viseme, index) => frames.push({ atMs: cursorMs + index * stepMs, viseme }));
    words.push({ charIndex: match.index, startMs: cursorMs, endMs: cursorMs + wordMs });
    cursorMs += wordMs + WORD_GAP_MS / safeRate;
  }

  frames.push({ atMs: cursorMs, viseme: 'rest' });
  return { frames, words, durationMs: cursorMs };
}

/** The viseme in effect at `timeMs`. */
export function visemeAt(timeline: VisemeTimeline, timeMs: number): VisemeName {
  let current: VisemeName = 'rest';
  for (const frame of timeline.frames) {
    if (frame.atMs > timeMs) break;
    current = frame.viseme;
  }
  return current;
}

/** Timeline position of the word starting at or before `charIndex`. */
export function timeForCharIndex(timeline: VisemeTimeline, charIndex: number): number {
  let startMs = 0;
  for (const word of timeline.words) {
    if (word.charIndex > charIndex) break;
    startMs = word.startMs;
  }
  return startMs;
}

/** Text spoken by `timeMs`, cut at a word boundary. */
export function textSpokenBy(text: string, timeline: VisemeTimeline, timeMs: number): string {
  if (timeMs >= timeline.durationMs) return text;
  const lastStarted = timeline.words.filter((word) => word.startMs <= timeMs).at(-1);
  if (!lastStarted) return '';
  const nextWord = timeline.words.find((word) => word.charIndex > lastStarted.charIndex);
  return text.slice(0, nextWord ? nextWord.charIndex : text.length).trimEnd();
}

export function lerpShape(from: MouthShape, to: MouthShape, amount: number): MouthShape {
  const t = Math.min(1, Math.max(0, amount));
  return { open: from.open + (to.open - from.open) * t, wide: from.wide + (to.wide - from.wide) * t };
}
