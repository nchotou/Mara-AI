import type { CSSProperties } from 'react';
import type { Persona } from '../../shared/personas.ts';

/** CSS variables that tint a region of the page with a persona's colours. */
export function personaStyle(persona: Persona): CSSProperties {
  return {
    '--persona': persona.look.accent,
    '--backdrop-a': persona.look.backdrop[0],
    '--backdrop-b': persona.look.backdrop[1],
  } as CSSProperties;
}
