import { useEffect, useRef } from 'react';
import { lerpBlendshapes, REST_BLENDSHAPES, synthesizeBlendshapes } from '../../shared/blendshapes.ts';
import type { BlendshapeFrame } from '../../shared/blendshapes.ts';
import type { Persona } from '../../shared/personas.ts';
import type { AgentLook, AgentProfile, AvatarMode } from '../../shared/types.ts';
import { MOUTH_SHAPES } from '../../shared/visemes.ts';
import type { MouthShape } from '../../shared/visemes.ts';
import { AvatarFace } from './AvatarFace.tsx';
import type { AvatarMood } from './AvatarFace.tsx';

interface AvatarRendererProps {
  agent?: AgentProfile;
  persona: Persona;
  mode?: AvatarMode;
  photoUrl?: string | null;
  styleSeed?: number;
  mood?: AvatarMood;
  getMouth?: () => MouthShape;
  label?: string;
  className?: string;
}

function drawStylized3D(ctx: CanvasRenderingContext2D, w: number, h: number, look: AgentLook, bs: BlendshapeFrame): void {
  ctx.clearRect(0, 0, w, h);
  const cx = w / 2 + bs.headYaw * 0.85;
  const cy = h * 0.46 + bs.headPitch * 0.7;

  // Ambient studio rim glow
  const glow = ctx.createRadialGradient(cx, cy, w * 0.1, cx, cy, w * 0.52);
  glow.addColorStop(0, `${look.accent}33`);
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((bs.headRoll * Math.PI) / 180);

  // Shoulders / torso
  const topGrad = ctx.createLinearGradient(0, h * 0.18, 0, h * 0.56);
  topGrad.addColorStop(0, look.top);
  topGrad.addColorStop(1, '#120f0e');
  ctx.fillStyle = topGrad;
  ctx.beginPath();
  ctx.ellipse(0, h * 0.44, w * 0.4, h * 0.24, 0, Math.PI, Math.PI * 2);
  ctx.fill();

  // Neck
  ctx.fillStyle = look.skinShade;
  ctx.fillRect(-w * 0.08, h * 0.14, w * 0.16, h * 0.2);

  // 3D volumetric head sphere shading
  const headGrad = ctx.createRadialGradient(-w * 0.07, -h * 0.08, w * 0.05, 0, 0, w * 0.28);
  headGrad.addColorStop(0, look.skin);
  headGrad.addColorStop(0.75, look.skin);
  headGrad.addColorStop(1, look.skinShade);
  ctx.fillStyle = headGrad;
  ctx.beginPath();
  ctx.ellipse(0, 0, w * 0.24, h * 0.26, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hair cap
  ctx.fillStyle = look.hair;
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.14, w * 0.245, h * 0.14, 0, Math.PI, Math.PI * 2);
  ctx.fill();

  // Eyes + blink + gaze
  const eyeY = -h * 0.02;
  const eyeOffsetX = w * 0.095;
  const eyeOpenL = Math.max(0.08, 1 - bs.eyeBlinkLeft);
  const eyeOpenR = Math.max(0.08, 1 - bs.eyeBlinkRight);
  const gazeDx = bs.eyeLookX * 3.5;
  const gazeDy = bs.eyeLookY * 2.5;

  for (const [dir, openAmt] of [
    [-1, eyeOpenL],
    [1, eyeOpenR],
  ] as const) {
    const ex = dir * eyeOffsetX;
    ctx.fillStyle = '#f8f5f0';
    ctx.beginPath();
    ctx.ellipse(ex, eyeY, w * 0.042, h * 0.03 * openAmt, 0, 0, Math.PI * 2);
    ctx.fill();

    if (openAmt > 0.22) {
      ctx.fillStyle = '#241814';
      ctx.beginPath();
      ctx.arc(ex + gazeDx, eyeY + gazeDy, w * 0.02, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ex + gazeDx - 2, eyeY + gazeDy - 2, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Brow
    const browLift = (dir < 0 ? bs.browOuterUpLeft : bs.browOuterUpRight) * 7 + bs.browInnerUp * 3;
    ctx.strokeStyle = look.hair;
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ex - w * 0.045, eyeY - h * 0.065 - browLift);
    ctx.quadraticCurveTo(ex, eyeY - h * 0.08 - browLift, ex + w * 0.045, eyeY - h * 0.065 - browLift * 0.8);
    ctx.stroke();
  }

  // Articulated ARKit mouth
  const mouthY = h * 0.125;
  const halfW = w * (0.068 + bs.mouthStretchLeft * 0.032 - bs.mouthPucker * 0.025);
  const jawDrop = h * (0.008 + bs.jawOpen * 0.065 + bs.mouthFunnel * 0.015);
  const smileLift = (bs.mouthSmileLeft + bs.mouthSmileRight) * 3.5;

  ctx.fillStyle = '#381312';
  ctx.strokeStyle = '#7d3a33';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-halfW, mouthY - smileLift * 0.5);
  ctx.quadraticCurveTo(0, mouthY - jawDrop * 0.25, halfW, mouthY - smileLift * 0.5);
  ctx.quadraticCurveTo(0, mouthY + jawDrop, -halfW, mouthY - smileLift * 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function drawPhotorealisticTwin(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  img: HTMLImageElement,
  look: AgentLook,
  bs: BlendshapeFrame,
): void {
  ctx.clearRect(0, 0, w, h);
  const dx = bs.headYaw * 0.65;
  const dy = bs.headPitch * 0.55;
  const scale = 1.05 + bs.jawOpen * 0.012;

  ctx.save();
  ctx.translate(w / 2 + dx, h / 2 + dy);
  ctx.rotate((bs.headRoll * 0.55 * Math.PI) / 180);
  ctx.scale(scale, scale);

  // Circular/rounded portrait mask with studio rim light
  ctx.beginPath();
  ctx.roundRect(-w * 0.45, -h * 0.45, w * 0.9, h * 0.9, w * 0.14);
  ctx.clip();

  const srcMin = Math.min(img.naturalWidth || w, img.naturalHeight || h);
  const sx = Math.max(0, ((img.naturalWidth || w) - srcMin) / 2);
  const sy = Math.max(0, ((img.naturalHeight || h) - srcMin) / 2);
  ctx.drawImage(img, sx, sy, srcMin, srcMin, -w * 0.48, -h * 0.48, w * 0.96, h * 0.96);

  // Subtle speech-synced studio rim & mouth articulation shading
  if (bs.jawOpen > 0.08) {
    ctx.fillStyle = `rgba(38, 12, 12, ${(bs.jawOpen * 0.28).toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(0, h * 0.17, w * (0.055 + bs.mouthStretchLeft * 0.02), h * (0.01 + bs.jawOpen * 0.022), 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // Active speech aura border
  ctx.strokeStyle = bs.jawOpen > 0.12 ? look.accent : 'rgba(255, 236, 217, 0.24)';
  ctx.lineWidth = bs.jawOpen > 0.12 ? 3 : 1.5;
  ctx.beginPath();
  ctx.roundRect(w * 0.05 + dx * 0.3, h * 0.05 + dy * 0.3, w * 0.9, h * 0.9, w * 0.14);
  ctx.stroke();
}

export function AvatarRenderer({
  agent,
  persona,
  mode,
  photoUrl,
  styleSeed = 1,
  mood = 'idle',
  getMouth,
  label,
  className,
}: AvatarRendererProps) {
  const effectiveMode: AvatarMode = mode ?? agent?.avatarMode ?? 'svg';
  const effectivePhoto = photoUrl !== undefined ? photoUrl : agent?.avatarPhotoUrl ?? null;
  const resolvedMode: AvatarMode =
    effectiveMode === 'photorealistic_twin' && !effectivePhoto ? 'stylized_3d' : effectiveMode;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const latestRef = useRef({ mood, getMouth, look: persona.look, resolvedMode, styleSeed });

  useEffect(() => {
    latestRef.current = { mood, getMouth, look: persona.look, resolvedMode, styleSeed };
  }, [mood, getMouth, persona.look, resolvedMode, styleSeed]);

  useEffect(() => {
    if (!effectivePhoto) {
      imageRef.current = null;
      return;
    }
    const img = new Image();
    img.onload = () => {
      imageRef.current = img;
    };
    img.src = effectivePhoto;
  }, [effectivePhoto]);

  useEffect(() => {
    if (resolvedMode === 'svg') return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const stillness = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frameId = 0;
    let current = REST_BLENDSHAPES;

    const tick = (timeMs: number): void => {
      const cfg = latestRef.current;
      const target = synthesizeBlendshapes({
        mouth: cfg.getMouth?.() ?? MOUTH_SHAPES.rest,
        mood: cfg.mood,
        timeMs,
        styleSeed: cfg.styleSeed,
        reducedMotion: stillness.matches,
      });
      current = lerpBlendshapes(current, target, 0.32);

      if (cfg.resolvedMode === 'photorealistic_twin' && imageRef.current) {
        drawPhotorealisticTwin(ctx, canvas.width, canvas.height, imageRef.current, cfg.look, current);
      } else {
        drawStylized3D(ctx, canvas.width, canvas.height, cfg.look, current);
      }
      frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [resolvedMode]);

  if (resolvedMode === 'svg') {
    return <AvatarFace persona={persona} mood={mood} getMouth={getMouth} label={label} className={className} />;
  }

  return (
    <canvas
      ref={canvasRef}
      width={320}
      height={360}
      className={className ? `${className} avatar-canvas` : 'avatar-canvas'}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}
