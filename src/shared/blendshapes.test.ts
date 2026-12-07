import { describe, expect, test } from 'vitest';
import { lerpBlendshapes, REST_BLENDSHAPES, synthesizeBlendshapes } from './blendshapes.ts';

describe('60fps ARKit blendshape synthesis', () => {
  test('maps speech jaw opening and produces bounded coefficients', () => {
    const idle = synthesizeBlendshapes({ mouth: { open: 0, wide: 0.5 }, mood: 'idle', timeMs: 500 });
    const speaking = synthesizeBlendshapes({ mouth: { open: 0.85, wide: 0.8 }, mood: 'speaking', timeMs: 500 });

    expect(speaking.jawOpen).toBeGreaterThan(idle.jawOpen);
    expect(speaking.mouthStretchLeft).toBeGreaterThan(idle.mouthStretchLeft);
    expect(speaking.jawOpen).toBeLessThanOrEqual(1);
    expect(speaking.jawOpen).toBeGreaterThanOrEqual(0);
    expect(Math.abs(speaking.headYaw)).toBeLessThanOrEqual(18);
    expect(Math.abs(speaking.headPitch)).toBeLessThanOrEqual(15);
  });

  test('respects reducedMotion by zeroing head pose and gaze shifts', () => {
    const reduced = synthesizeBlendshapes({
      mouth: { open: 0.6, wide: 0.5 },
      mood: 'speaking',
      timeMs: 1200,
      styleSeed: 42,
      reducedMotion: true,
    });

    expect(reduced.headYaw).toBe(0);
    expect(reduced.headPitch).toBe(0);
    expect(reduced.headRoll).toBe(0);
    expect(reduced.eyeBlinkLeft).toBe(0);
    expect(reduced.eyeLookX).toBe(0);
  });

  test('produces distinct probabilistic style variations for different styleSeed values', () => {
    const a = synthesizeBlendshapes({ mouth: { open: 0.5, wide: 0.5 }, mood: 'speaking', timeMs: 900, styleSeed: 7 });
    const b = synthesizeBlendshapes({ mouth: { open: 0.5, wide: 0.5 }, mood: 'speaking', timeMs: 900, styleSeed: 99 });

    expect(a.headYaw).not.toBe(b.headYaw);
    expect(a.mouthSmileLeft).not.toBe(b.mouthSmileLeft);
  });

  test('interpolates cleanly between frames', () => {
    const target = synthesizeBlendshapes({ mouth: { open: 1, wide: 0.9 }, mood: 'speaking', timeMs: 250 });
    const mid = lerpBlendshapes(REST_BLENDSHAPES, target, 0.5);

    expect(mid.jawOpen).toBeCloseTo((REST_BLENDSHAPES.jawOpen + target.jawOpen) / 2, 5);
  });
});
