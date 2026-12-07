import type { MouthShape } from '../../shared/visemes.ts';

/** Small decisions about browser devices, kept apart from the browser so they can be tested. */

export interface VoiceLike {
  name: string;
  lang: string;
  default: boolean;
}

/**
 * Picks an installed voice: the first preferred name found among voices in the
 * right language, else that language's default, else anything at all.
 */
export function pickVoice<V extends VoiceLike>(voices: readonly V[], preferred: readonly string[], language: string): V | null {
  const base = (language.split('-')[0] ?? '').toLowerCase();
  const sameLanguage = voices.filter((voice) => voice.lang.toLowerCase().startsWith(base));
  const pool = sameLanguage.length > 0 ? sameLanguage : voices;
  for (const name of preferred) {
    const match = pool.find((voice) => voice.name.toLowerCase().includes(name.toLowerCase()));
    if (match) return match;
  }
  return pool.find((voice) => voice.default) ?? pool[0] ?? null;
}

/** `lost` is a device that was working and then stopped, as when it is unplugged mid-call. */
export type MediaProblem = 'blocked' | 'missing' | 'busy' | 'unsupported' | 'lost' | 'unknown';
export type MediaKind = 'microphone' | 'camera';

/** Maps the name of a getUserMedia error to what went wrong, in our terms. */
export function mediaProblemFor(errorName: string): MediaProblem {
  if (errorName === 'NotAllowedError' || errorName === 'SecurityError') return 'blocked';
  if (errorName === 'NotFoundError' || errorName === 'OverconstrainedError') return 'missing';
  if (errorName === 'NotReadableError' || errorName === 'AbortError') return 'busy';
  if (errorName === 'TypeError' || errorName === 'NotSupportedError') return 'unsupported';
  return 'unknown';
}

/** What to tell the caller, including what they can do about it. */
export function mediaProblemCopy(problem: MediaProblem, kind: MediaKind): string {
  switch (problem) {
    case 'blocked':
      return `Your browser is blocking the ${kind}. Allow it from the site settings in the address bar, then try again.`;
    case 'missing':
      return `No ${kind} was found. Plug one in, or carry on without it.`;
    case 'busy':
      return `Another app is using the ${kind}. Close it there, then try again.`;
    case 'unsupported':
      return `This browser can’t use the ${kind} here. Tandem needs a secure page (https or localhost).`;
    case 'lost':
      return `The ${kind} stopped working. Check it is still plugged in, then turn it off and on again here.`;
    case 'unknown':
      return `The ${kind} couldn’t be started. Try again.`;
  }
}

const MOUTH_CENTER_X = 100;
const MOUTH_CENTER_Y = 139;

/** SVG path for the mouth: a smile line when closed, opening downward as the jaw drops. */
export function mouthPath(shape: MouthShape): string {
  const open = Math.min(1, Math.max(0, shape.open));
  const wide = Math.min(1, Math.max(0, shape.wide));
  const halfWidth = 13 + wide * 7 - open * 1.5;
  const left = (MOUTH_CENTER_X - halfWidth).toFixed(1);
  const right = (MOUTH_CENTER_X + halfWidth).toFixed(1);
  const upperY = (MOUTH_CENTER_Y + 4 - open * 9).toFixed(1);
  const lowerY = (MOUTH_CENTER_Y + 7 + open * 25).toFixed(1);
  return `M${left} ${MOUTH_CENTER_Y} Q${MOUTH_CENTER_X} ${upperY} ${right} ${MOUTH_CENTER_Y} Q${MOUTH_CENTER_X} ${lowerY} ${left} ${MOUTH_CENTER_Y} Z`;
}

/** RMS of a time-domain audio buffer (bytes centred on 128), scaled to 0..1. */
export function levelFromSamples(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let sumOfSquares = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const centred = ((samples[index] ?? 128) - 128) / 128;
    sumOfSquares += centred * centred;
  }
  const rms = Math.sqrt(sumOfSquares / samples.length);
  return Math.min(1, rms * 4);
}

const LEVEL_STEPS = 20;

/** Rounds a loudness reading to one of a few steps between 0 and 1. */
export function quantizeLevel(level: number): number {
  return Math.round(Math.min(1, Math.max(0, level)) * LEVEL_STEPS) / LEVEL_STEPS;
}
