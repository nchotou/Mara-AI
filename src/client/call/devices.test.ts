import { describe, expect, test } from 'vitest';
import { MOUTH_SHAPES } from '../../shared/visemes.ts';
import { levelFromSamples, mediaProblemCopy, mediaProblemFor, mouthPath, pickVoice, quantizeLevel } from './devices.ts';
import type { MediaProblem, VoiceLike } from './devices.ts';

const voice = (name: string, lang: string, isDefault: boolean = false): VoiceLike => ({ name, lang, default: isDefault });

describe('pickVoice', () => {
  const installed = [voice('Hortense', 'fr-FR', true), voice('Microsoft David', 'en-US'), voice('Microsoft Aria Online', 'en-US'), voice('Daniel', 'en-GB')];

  test('takes the first preferred name that is installed in the right language', () => {
    expect(pickVoice(installed, ['Jenny', 'Aria', 'David'], 'en')?.name).toBe('Microsoft Aria Online');
  });

  test('falls back to the language default, then to the first voice in that language', () => {
    const withDefault = [...installed, voice('Zed', 'en-AU', true)];

    expect(pickVoice(withDefault, ['Nobody'], 'en-US')?.name).toBe('Zed');
    expect(pickVoice(installed, ['Nobody'], 'en-US')?.name).toBe('Microsoft David');
  });

  test('uses any voice when none speak the language, and null when there are none', () => {
    expect(pickVoice(installed, ['Nobody'], 'ja')?.name).toBe('Hortense');
    expect(pickVoice([], ['Aria'], 'en')).toBeNull();
  });
});

describe('media problems', () => {
  test.each<[string, MediaProblem]>([
    ['NotAllowedError', 'blocked'],
    ['SecurityError', 'blocked'],
    ['NotFoundError', 'missing'],
    ['OverconstrainedError', 'missing'],
    ['NotReadableError', 'busy'],
    ['AbortError', 'busy'],
    ['TypeError', 'unsupported'],
    ['SomethingElse', 'unknown'],
  ])('reads %s as %s', (name, problem) => {
    expect(mediaProblemFor(name)).toBe(problem);
  });

  test('explains each problem and names the device', () => {
    const problems: MediaProblem[] = ['blocked', 'missing', 'busy', 'unsupported', 'lost', 'unknown'];

    const copy = problems.map((problem) => mediaProblemCopy(problem, 'camera'));

    expect(new Set(copy).size).toBe(problems.length);
    expect(copy.every((line) => line.includes('camera'))).toBe(true);
    expect(mediaProblemCopy('blocked', 'microphone')).toContain('Allow it');
  });
});

describe('mouthPath', () => {
  const lowestPoint = (path: string): number => Number(path.split(' ').at(-4));

  test('draws a closed shape that drops further as the jaw opens', () => {
    const closed = mouthPath(MOUTH_SHAPES.closed);
    const open = mouthPath(MOUTH_SHAPES.open);

    expect(closed.startsWith('M')).toBe(true);
    expect(closed.endsWith('Z')).toBe(true);
    expect(lowestPoint(open)).toBeGreaterThan(lowestPoint(closed));
  });

  test('is wider for a spread mouth than a rounded one, and clamps wild values', () => {
    const leftEdge = (path: string): number => Number(path.slice(1).split(' ')[0]);

    expect(leftEdge(mouthPath(MOUTH_SHAPES.wide))).toBeLessThan(leftEdge(mouthPath(MOUTH_SHAPES.round)));
    expect(mouthPath({ open: 9, wide: -3 })).toBe(mouthPath({ open: 1, wide: 0 }));
  });
});

describe('levelFromSamples', () => {
  test('is zero for silence and for no samples at all', () => {
    expect(levelFromSamples(new Uint8Array(64).fill(128))).toBe(0);
    expect(levelFromSamples([])).toBe(0);
  });

  test('rises with loudness and never exceeds one', () => {
    const quiet = levelFromSamples(Uint8Array.from({ length: 64 }, (_, index) => (index % 2 ? 132 : 124)));
    const loud = levelFromSamples(Uint8Array.from({ length: 64 }, (_, index) => (index % 2 ? 255 : 0)));

    expect(quiet).toBeGreaterThan(0);
    expect(quiet).toBeLessThan(loud);
    expect(loud).toBe(1);
  });

  test('is rounded to a few steps, so nearly equal readings count as no change', () => {
    expect(quantizeLevel(0.512)).toBe(quantizeLevel(0.49));
    expect(quantizeLevel(0.512)).toBe(0.5);
    expect(quantizeLevel(0.01)).toBe(0);
    expect(quantizeLevel(7)).toBe(1);
    expect(quantizeLevel(-1)).toBe(0);
  });
});
