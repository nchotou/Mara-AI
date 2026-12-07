import type { Persona } from '../../shared/personas.ts';
import type { BrainStatus, CameraFrame, Role } from '../../shared/types.ts';

export interface HistoryTurn {
  role: Role;
  text: string;
  interrupted: boolean;
}

export interface BrainTurn {
  persona: Persona;
  /** Earlier turns, oldest first. Does not include `userText`. */
  history: readonly HistoryTurn[];
  userText: string;
  frame?: CameraFrame;
  /** Optional dynamic context (retrieved memories & active skill instructions). */
  contextPrompt?: string;
  signal: AbortSignal;
}

export interface Brain {
  status(): BrainStatus;
  /** Yields the reply as it is generated. */
  reply(turn: BrainTurn): AsyncIterable<string>;
}

/** The provider cannot be used at all (bad or missing credentials). */
export class BrainUnavailableError extends Error {
  override name = 'BrainUnavailableError';
}

/** The provider is temporarily overloaded or rate limited. */
export class BrainBusyError extends Error {
  override name = 'BrainBusyError';
}
