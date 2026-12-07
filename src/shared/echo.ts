/**
 * Open speakers let the microphone hear the assistant. Before treating speech
 * heard mid-reply as an interruption, check it is not the reply itself.
 */

/** Share of heard words that must appear in the reply to call it an echo. */
export const ECHO_OVERLAP_THRESHOLD = 0.6;
/** Fewer words than this is too little evidence to interrupt on. */
export const MIN_INTERRUPT_WORDS = 2;

export function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s']/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/** Share of `heard` words that also occur in `spoken`, from 0 to 1. */
export function overlapRatio(heard: string, spoken: string): number {
  const heardWords = normalizeWords(heard);
  if (heardWords.length === 0) return 0;
  const spokenWords = new Set(normalizeWords(spoken));
  const matched = heardWords.filter((word) => spokenWords.has(word)).length;
  return matched / heardWords.length;
}

export function isLikelyEcho(heard: string, spoken: string): boolean {
  return overlapRatio(heard, spoken) >= ECHO_OVERLAP_THRESHOLD;
}

/** True when speech heard while the assistant talks is a real interruption. */
export function isInterruption(heard: string, spoken: string): boolean {
  if (normalizeWords(heard).length < MIN_INTERRUPT_WORDS) return false;
  return !isLikelyEcho(heard, spoken);
}
