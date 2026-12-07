import { describe, expect, test } from 'vitest';
import {
  buildVisemeTimeline,
  countSyllables,
  lerpShape,
  MOUTH_SHAPES,
  textSpokenBy,
  timeForCharIndex,
  visemeAt,
  wordToVisemes,
} from './visemes.ts';

describe('wordToVisemes', () => {
  test('maps letters to mouth shapes and collapses repeats', () => {
    expect(wordToVisemes('mama')).toEqual(['closed', 'open', 'closed', 'open']);
    expect(wordToVisemes('see')).toEqual(['teeth', 'wide']);
    expect(wordToVisemes('woo')).toEqual(['round']);
  });

  test('rests on a token with no mapped letters', () => {
    expect(wordToVisemes("'")).toEqual(['rest']);
  });
});

describe('countSyllables', () => {
  test('counts vowel groups with a floor of one', () => {
    expect(countSyllables('conversation')).toBe(4);
    expect(countSyllables('hmm')).toBe(1);
  });
});

describe('buildVisemeTimeline', () => {
  test('lays words out in order and ends at rest', () => {
    const timeline = buildVisemeTimeline('Hi there, friend.');

    expect(timeline.words.map((word) => word.charIndex)).toEqual([0, 3, 10]);
    expect(timeline.frames.at(-1)).toEqual({ atMs: timeline.durationMs, viseme: 'rest' });
    expect(timeline.frames.every((frame, index, all) => index === 0 || frame.atMs >= all[index - 1]!.atMs)).toBe(true);
  });

  test('a faster voice finishes sooner', () => {
    const slow = buildVisemeTimeline('A reasonably long sentence to say.', 0.8);
    const fast = buildVisemeTimeline('A reasonably long sentence to say.', 1.6);

    expect(fast.durationMs).toBeLessThan(slow.durationMs);
  });

  test('clamps an absurd rate instead of dividing by zero', () => {
    expect(Number.isFinite(buildVisemeTimeline('hello', 0).durationMs)).toBe(true);
  });

  test('pauses on punctuation', () => {
    const plain = buildVisemeTimeline('one two');
    const paused = buildVisemeTimeline('one, two');

    expect(paused.durationMs).toBeGreaterThan(plain.durationMs);
  });

  test('handles empty text', () => {
    expect(buildVisemeTimeline('')).toEqual({ frames: [{ atMs: 0, viseme: 'rest' }], words: [], durationMs: 0 });
  });
});

describe('sampling a timeline', () => {
  const text = 'Mama is home.';
  const timeline = buildVisemeTimeline(text);

  test('reads the viseme in effect at a time', () => {
    expect(visemeAt(timeline, 0)).toBe('closed');
    expect(visemeAt(timeline, -5)).toBe('rest');
    expect(visemeAt(timeline, timeline.durationMs + 1)).toBe('rest');
  });

  test('re-anchors to the word a boundary event names', () => {
    const second = timeline.words[1]!;

    expect(timeForCharIndex(timeline, second.charIndex)).toBe(second.startMs);
    expect(timeForCharIndex(timeline, second.charIndex + 1)).toBe(second.startMs);
    expect(timeForCharIndex(timeline, 0)).toBe(0);
  });

  test('reports what has been spoken so far, at word boundaries', () => {
    const second = timeline.words[1]!;

    expect(textSpokenBy(text, timeline, -1)).toBe('');
    expect(textSpokenBy(text, timeline, 1)).toBe('Mama');
    expect(textSpokenBy(text, timeline, second.startMs + 1)).toBe('Mama is');
    expect(textSpokenBy(text, timeline, timeline.durationMs)).toBe(text);
  });
});

describe('lerpShape', () => {
  test('interpolates and clamps', () => {
    expect(lerpShape(MOUTH_SHAPES.closed, MOUTH_SHAPES.open, 0.5).open).toBeCloseTo(0.45);
    expect(lerpShape(MOUTH_SHAPES.closed, MOUTH_SHAPES.open, 5)).toEqual(MOUTH_SHAPES.open);
    expect(lerpShape(MOUTH_SHAPES.closed, MOUTH_SHAPES.open, -1)).toEqual(MOUTH_SHAPES.closed);
  });
});
