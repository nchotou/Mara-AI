import { useEffect, useId, useRef } from 'react';
import type { Persona } from '../../shared/personas.ts';
import { lerpShape, MOUTH_SHAPES } from '../../shared/visemes.ts';
import type { MouthShape } from '../../shared/visemes.ts';
import { mouthPath } from '../call/devices.ts';

export type AvatarMood = 'idle' | 'listening' | 'thinking' | 'speaking';

interface AvatarFaceProps {
  persona: Persona;
  mood?: AvatarMood;
  /** Polled every frame for the mouth shape; the mouth rests when omitted. */
  getMouth?: () => MouthShape;
  /** Accessible name. Without one the face is treated as decoration. */
  label?: string;
  className?: string;
}

interface Pose {
  tilt: number;
  browLift: number;
  gazeX: number;
  gazeY: number;
}

const POSES: Readonly<Record<AvatarMood, Pose>> = {
  idle: { tilt: 0, browLift: 0, gazeX: 0, gazeY: 0 },
  listening: { tilt: 1.8, browLift: 1.2, gazeX: 0, gazeY: 0 },
  thinking: { tilt: -1.2, browLift: 2.6, gazeX: -2.4, gazeY: -2 },
  speaking: { tilt: 0, browLift: 0.6, gazeX: 0, gazeY: 0 },
};

const MOUTH_EASE = 0.38;
const POSE_EASE = 0.08;
const BLINK_MS = 130;
const EYE_COLOR = '#231612';
const BLUSH_COLOR = '#ee6f5c';

function nextBlinkDelay(): number {
  return 2_400 + Math.random() * 3_400;
}

/** Drives the parts of the face that move, writing straight to the SVG so React does not re-render per frame. */
function useFaceMotion(mood: AvatarMood, getMouth: (() => MouthShape) | undefined) {
  const headRef = useRef<SVGGElement>(null);
  const mouthRef = useRef<SVGPathElement>(null);
  const eyesRef = useRef<SVGGElement>(null);
  const lidsRef = useRef<SVGGElement>(null);
  const browsRef = useRef<SVGGElement>(null);
  const latest = useRef({ mood, getMouth });

  useEffect(() => {
    latest.current = { mood, getMouth };
  }, [mood, getMouth]);

  useEffect(() => {
    const stillness = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let mouth = MOUTH_SHAPES.rest;
    let pose = POSES.idle;
    let blinkAt = performance.now() + nextBlinkDelay();

    const draw = (time: number): void => {
      const target = POSES[latest.current.mood];
      mouth = lerpShape(mouth, latest.current.getMouth?.() ?? MOUTH_SHAPES.rest, MOUTH_EASE);
      pose = {
        tilt: pose.tilt + (target.tilt - pose.tilt) * POSE_EASE,
        browLift: pose.browLift + (target.browLift - pose.browLift) * POSE_EASE,
        gazeX: pose.gazeX + (target.gazeX - pose.gazeX) * POSE_EASE,
        gazeY: pose.gazeY + (target.gazeY - pose.gazeY) * POSE_EASE,
      };
      if (time > blinkAt + BLINK_MS) blinkAt = time + nextBlinkDelay();
      const blinking = time >= blinkAt;
      const sway = stillness.matches ? 0 : Math.sin(time / 1900) * 0.9 + (latest.current.mood === 'speaking' ? Math.sin(time / 330) * 0.5 : 0);
      const breath = stillness.matches ? 0 : Math.sin(time / 2600) * 1.2;

      mouthRef.current?.setAttribute('d', mouthPath(mouth));
      headRef.current?.setAttribute('transform', `translate(0 ${breath.toFixed(2)}) rotate(${(pose.tilt + sway).toFixed(2)} 100 165)`);
      eyesRef.current?.setAttribute('transform', `translate(${pose.gazeX.toFixed(2)} ${pose.gazeY.toFixed(2)})`);
      browsRef.current?.setAttribute('transform', `translate(0 ${(-pose.browLift).toFixed(2)})`);
      lidsRef.current?.setAttribute('opacity', blinking ? '1' : '0');
      frame = requestAnimationFrame(draw);
    };

    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  return { headRef, mouthRef, eyesRef, lidsRef, browsRef };
}

const HAIR_BACK: Readonly<Record<Persona['look']['hairStyle'], string | null>> = {
  bob: 'M40 98 C38 30 162 30 160 98 L161 152 C161 168 143 170 141 155 L141 96 L59 96 L59 155 C57 170 39 168 39 152 Z',
  crop: null,
};

const HAIR_FRONT: Readonly<Record<Persona['look']['hairStyle'], string>> = {
  bob: 'M50 100 C44 50 78 33 104 35 C136 37 156 62 150 100 C143 79 129 67 113 64 C103 77 78 85 58 81 C54 87 51 93 50 100 Z',
  crop: 'M51 92 C45 50 76 35 100 35 C124 35 155 50 149 92 C143 71 128 60 100 60 C72 60 57 71 51 92 Z',
};

/** An illustrated face for a persona. Original artwork, drawn in SVG. */
export function AvatarFace({ persona, mood = 'idle', getMouth, label, className }: AvatarFaceProps) {
  const { look } = persona;
  const gradientId = useId();
  const { headRef, mouthRef, eyesRef, lidsRef, browsRef } = useFaceMotion(mood, getMouth);
  const hairBack = HAIR_BACK[look.hairStyle];

  return (
    <svg className={className} viewBox="0 0 200 240" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={look.top} />
          <stop offset="1" stopColor={look.top} stopOpacity="0.7" />
        </linearGradient>
      </defs>
      <path d="M12 240 C12 198 50 180 100 180 C150 180 188 198 188 240 Z" fill={`url(#${gradientId})`} />
      <rect x="83" y="140" width="34" height="50" rx="15" fill={look.skinShade} />
      <path d="M80 183 Q100 205 120 183 L117 176 L83 176 Z" fill={look.skinShade} />
      <g ref={headRef}>
        {hairBack && <path d={hairBack} fill={look.hair} />}
        <ellipse cx="51" cy="108" rx="7" ry="11" fill={look.skinShade} />
        <ellipse cx="149" cy="108" rx="7" ry="11" fill={look.skinShade} />
        <path d="M52 98 C52 58 74 42 100 42 C126 42 148 58 148 98 C148 134 128 162 100 162 C72 162 52 134 52 98 Z" fill={look.skin} />
        <path d={HAIR_FRONT[look.hairStyle]} fill={look.hair} />
        <circle cx="68" cy="124" r="10" fill={BLUSH_COLOR} opacity="0.16" />
        <circle cx="132" cy="124" r="10" fill={BLUSH_COLOR} opacity="0.16" />
        <g ref={browsRef} fill="none" stroke={look.hair} strokeWidth="3.6" strokeLinecap="round">
          <path d="M67 89 Q77 83 88 88" />
          <path d="M112 88 Q123 83 133 89" />
        </g>
        <g ref={eyesRef} fill={EYE_COLOR}>
          <ellipse cx="78" cy="104" rx="5.4" ry="6.8" />
          <ellipse cx="122" cy="104" rx="5.4" ry="6.8" />
          <circle cx="76.4" cy="101.4" r="1.6" fill="#fff" opacity="0.85" />
          <circle cx="120.4" cy="101.4" r="1.6" fill="#fff" opacity="0.85" />
        </g>
        <g ref={lidsRef} opacity="0" fill={look.skin} stroke={look.skinShade} strokeWidth="1.6" strokeLinecap="round">
          <ellipse cx="78" cy="103" rx="8.5" ry="9.5" stroke="none" />
          <ellipse cx="122" cy="103" rx="8.5" ry="9.5" stroke="none" />
          <path d="M71 106 Q78 109 85 106" fill="none" />
          <path d="M115 106 Q122 109 129 106" fill="none" />
        </g>
        <path d="M100 108 Q95.5 121 101 124.5" fill="none" stroke={look.skinShade} strokeWidth="2.4" strokeLinecap="round" />
        <path ref={mouthRef} d={mouthPath(MOUTH_SHAPES.rest)} fill="#3b1413" stroke="#7d3a33" strokeWidth="2" strokeLinejoin="round" />
      </g>
    </svg>
  );
}
