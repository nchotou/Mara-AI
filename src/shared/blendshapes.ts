import type { MouthShape } from './visemes.ts';

export type ExpressionMood = 'idle' | 'listening' | 'thinking' | 'speaking';

/**
 * Subset of ARKit-compatible facial blendshape channels + 3-axis head pose
 * driven at 60 fps by the call engine and optional GPU sidecars.
 */
export interface BlendshapeFrame {
  jawOpen: number;
  mouthSmileLeft: number;
  mouthSmileRight: number;
  mouthFunnel: number;
  mouthPucker: number;
  mouthStretchLeft: number;
  mouthStretchRight: number;
  browInnerUp: number;
  browOuterUpLeft: number;
  browOuterUpRight: number;
  eyeBlinkLeft: number;
  eyeBlinkRight: number;
  eyeLookX: number;
  eyeLookY: number;
  cheekPuff: number;
  headYaw: number;
  headPitch: number;
  headRoll: number;
}

export const REST_BLENDSHAPES: BlendshapeFrame = {
  jawOpen: 0.04,
  mouthSmileLeft: 0.14,
  mouthSmileRight: 0.14,
  mouthFunnel: 0,
  mouthPucker: 0,
  mouthStretchLeft: 0.05,
  mouthStretchRight: 0.05,
  browInnerUp: 0.04,
  browOuterUpLeft: 0.04,
  browOuterUpRight: 0.04,
  eyeBlinkLeft: 0,
  eyeBlinkRight: 0,
  eyeLookX: 0,
  eyeLookY: 0,
  cheekPuff: 0,
  headYaw: 0,
  headPitch: 0,
  headRoll: 0,
};

export interface BlendshapeInput {
  mouth: MouthShape;
  mood: ExpressionMood;
  timeMs: number;
  styleSeed?: number;
  reducedMotion?: boolean;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function clampRange(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Deterministic pseudo-random phase offset in [0, 2π) from an integer seed. */
function seedPhase(seed: number, salt: number): number {
  const x = Math.sin(seed * 12.9898 + salt * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * Math.PI * 2;
}

/**
 * Synthesizes 60fps ARKit blendshape coefficients from speech mouth targets
 * plus seeded probabilistic micro-expressions (speaking nods, brow emphasis,
 * natural blink cadence, and gaze micro-shifts).
 */
export function synthesizeBlendshapes(input: BlendshapeInput): BlendshapeFrame {
  const open = clamp01(input.mouth.open);
  const wide = clamp01(input.mouth.wide);
  const seed = input.styleSeed ?? 1;
  const p1 = seedPhase(seed, 1);
  const p2 = seedPhase(seed, 2);
  const p3 = seedPhase(seed, 3);
  const t = input.timeMs / 1000;

  const isSpeaking = input.mood === 'speaking';
  const isListening = input.mood === 'listening';
  const isThinking = input.mood === 'thinking';

  // Blink window: ~130ms blink every ~3.6s, deterministic from time + seed.
  const blinkPeriod = 3.2 + (seed % 5) * 0.35;
  const blinkPhase = (t + (seed % 7) * 0.4) % blinkPeriod;
  const blink = !input.reducedMotion && blinkPhase < 0.14 ? Math.sin((blinkPhase / 0.14) * Math.PI) : 0;

  const speechEnergy = isSpeaking ? 0.35 + open * 0.65 : 0;
  const nodWave = input.reducedMotion ? 0 : Math.sin(t * 4.2 + p1) * speechEnergy;
  const swayWave = input.reducedMotion ? 0 : Math.sin(t * 0.9 + p2);
  const rollWave = input.reducedMotion ? 0 : Math.sin(t * 1.3 + p3);

  const browAccent = isThinking
    ? 0.38
    : isListening
      ? 0.16
      : isSpeaking
        ? clamp01(0.12 + open * 0.28 + Math.sin(t * 2.7 + p1) * 0.08)
        : 0.04;

  const asymmetry = ((seed % 11) - 5) * 0.015;
  const funnel = clamp01((1 - wide) * 0.85 * (0.2 + open * 0.8));
  const pucker = clamp01((1 - wide) * 0.72 * (1 - open * 0.3));
  const stretch = clamp01((wide - 0.45) * 1.4);
  const smileBase = isListening ? 0.26 : isSpeaking ? 0.18 : 0.14;

  return {
    jawOpen: clamp01(open * 0.95 + (isSpeaking ? 0.04 : 0)),
    mouthSmileLeft: clamp01(smileBase + stretch * 0.25 + asymmetry),
    mouthSmileRight: clamp01(smileBase + stretch * 0.25 - asymmetry),
    mouthFunnel: funnel,
    mouthPucker: pucker,
    mouthStretchLeft: stretch,
    mouthStretchRight: stretch,
    browInnerUp: clamp01(browAccent + (isThinking ? 0.1 : 0)),
    browOuterUpLeft: clamp01(browAccent * 0.9 + Math.max(0, asymmetry)),
    browOuterUpRight: clamp01(browAccent * 0.9 + Math.max(0, -asymmetry)),
    eyeBlinkLeft: clamp01(blink),
    eyeBlinkRight: clamp01(blink),
    eyeLookX: input.reducedMotion ? 0 : isThinking ? -0.45 : clampRange(Math.sin(t * 0.55 + p2) * 0.12, -1, 1),
    eyeLookY: input.reducedMotion ? 0 : isThinking ? -0.35 : clampRange(Math.cos(t * 0.42 + p3) * 0.08, -1, 1),
    cheekPuff: clamp01(open * 0.12 + (isSpeaking ? 0.05 : 0)),
    headYaw: input.reducedMotion ? 0 : clampRange(swayWave * (isSpeaking ? 4.5 : 2.2) + (isThinking ? -3.5 : 0), -18, 18),
    headPitch: input.reducedMotion ? 0 : clampRange(nodWave * 3.8 + (isListening ? -1.4 : 0) + (isThinking ? -2.2 : 0), -15, 15),
    headRoll: input.reducedMotion ? 0 : clampRange(rollWave * (isSpeaking ? 2.4 : 1.1) + (isListening ? 2.2 : 0), -12, 12),
  };
}

export function lerpBlendshapes(from: BlendshapeFrame, to: BlendshapeFrame, amount: number): BlendshapeFrame {
  const t = clamp01(amount);
  const lerp = (a: number, b: number): number => a + (b - a) * t;
  return {
    jawOpen: lerp(from.jawOpen, to.jawOpen),
    mouthSmileLeft: lerp(from.mouthSmileLeft, to.mouthSmileLeft),
    mouthSmileRight: lerp(from.mouthSmileRight, to.mouthSmileRight),
    mouthFunnel: lerp(from.mouthFunnel, to.mouthFunnel),
    mouthPucker: lerp(from.mouthPucker, to.mouthPucker),
    mouthStretchLeft: lerp(from.mouthStretchLeft, to.mouthStretchLeft),
    mouthStretchRight: lerp(from.mouthStretchRight, to.mouthStretchRight),
    browInnerUp: lerp(from.browInnerUp, to.browInnerUp),
    browOuterUpLeft: lerp(from.browOuterUpLeft, to.browOuterUpLeft),
    browOuterUpRight: lerp(from.browOuterUpRight, to.browOuterUpRight),
    eyeBlinkLeft: lerp(from.eyeBlinkLeft, to.eyeBlinkLeft),
    eyeBlinkRight: lerp(from.eyeBlinkRight, to.eyeBlinkRight),
    eyeLookX: lerp(from.eyeLookX, to.eyeLookX),
    eyeLookY: lerp(from.eyeLookY, to.eyeLookY),
    cheekPuff: lerp(from.cheekPuff, to.cheekPuff),
    headYaw: lerp(from.headYaw, to.headYaw),
    headPitch: lerp(from.headPitch, to.headPitch),
    headRoll: lerp(from.headRoll, to.headRoll),
  };
}
