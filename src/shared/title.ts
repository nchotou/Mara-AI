import { LIMITS } from './types.ts';

export const UNTITLED = 'New conversation';

/** A short title from the caller's first words. */
export function deriveTitle(text: string, max: number = 60): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return UNTITLED;
  const capitalized = clean.charAt(0).toUpperCase() + clean.slice(1);
  if (capitalized.length <= max) return capitalized.replace(/[.,;:]+$/, '');
  const cut = capitalized.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.5 ? cut.slice(0, lastSpace) : cut).replace(/[.,;:]+$/, '')}…`;
}

export function clampTitle(title: string): string {
  return title.replace(/\s+/g, ' ').trim().slice(0, LIMITS.titleMax);
}
