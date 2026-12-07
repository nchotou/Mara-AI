import { buildVisemeTimeline, MOUTH_SHAPES, textSpokenBy, timeForCharIndex, visemeAt } from '../../shared/visemes.ts';
import type { MouthShape, VisemeTimeline } from '../../shared/visemes.ts';

/**
 * Follows the persona's speech sentence by sentence. From that it answers two
 * questions: what shape the mouth should be right now, and how much of the
 * reply the caller has actually heard.
 */

/** Sentences kept for telling the persona's own voice apart from the caller's. */
const RECENT_SENTENCES = 3;

export interface SpeechTracker {
  /** A new reply is starting; forget the previous one. */
  begin(): void;
  sentenceStarted(sentence: string, nowMs: number): void;
  /** The voice reported reaching `charIndex`; re-times the sentence to match. */
  boundary(charIndex: number, nowMs: number): void;
  sentenceEnded(): void;
  /** Speech was cut off; the current sentence is no longer being spoken. */
  stop(): void;
  /** Everything of this reply that has been said aloud by `nowMs`. */
  heardText(nowMs: number): string;
  /** The last few sentences spoken, for echo detection. */
  recentText(): string;
  mouthAt(nowMs: number): MouthShape;
}

interface CurrentSentence {
  text: string;
  timeline: VisemeTimeline;
  startedAt: number;
  /** Correction from the voice's own progress reports, in timeline ms. */
  offsetMs: number;
}

export function createSpeechTracker(rate: number): SpeechTracker {
  let finished: readonly string[] = [];
  let recent: readonly string[] = [];
  let current: CurrentSentence | null = null;

  const elapsed = (sentence: CurrentSentence, nowMs: number): number => nowMs - sentence.startedAt + sentence.offsetMs;

  return {
    begin() {
      finished = [];
      current = null;
    },

    sentenceStarted(sentence, nowMs) {
      current = { text: sentence, timeline: buildVisemeTimeline(sentence, rate), startedAt: nowMs, offsetMs: 0 };
      recent = [...recent, sentence].slice(-RECENT_SENTENCES);
    },

    boundary(charIndex, nowMs) {
      if (!current) return;
      const expectedMs = timeForCharIndex(current.timeline, charIndex);
      current = { ...current, offsetMs: expectedMs - (nowMs - current.startedAt) };
    },

    sentenceEnded() {
      if (!current) return;
      finished = [...finished, current.text];
      current = null;
    },

    stop() {
      current = null;
    },

    heardText(nowMs) {
      const partial = current ? textSpokenBy(current.text, current.timeline, elapsed(current, nowMs)) : '';
      return [...finished, partial].filter(Boolean).join(' ');
    },

    recentText: () => recent.join(' '),

    mouthAt(nowMs) {
      if (!current) return MOUTH_SHAPES.rest;
      return MOUTH_SHAPES[visemeAt(current.timeline, elapsed(current, nowMs))];
    },
  };
}
