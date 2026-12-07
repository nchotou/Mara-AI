/** Types shared by the browser and the server. */

export type Role = 'user' | 'assistant';
export type ConversationStatus = 'live' | 'ended';
export type PersonaId = 'mara' | 'idris';

export interface Message {
  id: string;
  conversationId: string;
  role: Role;
  text: string;
  createdAt: number;
  /** True when the caller cut the assistant off; `text` holds only what was heard. */
  interrupted: boolean;
}

export interface Conversation {
  id: string;
  personaId: PersonaId;
  title: string;
  status: ConversationStatus;
  shared: boolean;
  createdAt: number;
  endedAt: number | null;
  messageCount: number;
}

export interface ConversationDetail extends Conversation {
  messages: Message[];
  isOwner: boolean;
}

export type BrainProvider = 'claude' | 'scripted';

export interface BrainStatus {
  provider: BrainProvider;
  model: string | null;
  note: string;
}

export interface ServerStatus {
  brain: BrainStatus;
  sessionMinutes: number;
}

export interface CameraFrame {
  mediaType: 'image/jpeg';
  /** Base64 without a data: prefix. */
  data: string;
}

/** Sent with a turn when the caller cut the previous reply short. */
export interface InterruptedTurn {
  /** What the caller actually heard of the last reply before cutting in. */
  heardText: string;
}

export interface TurnRequest {
  text: string;
  frame?: CameraFrame;
  interrupted?: InterruptedTurn;
}

/** Server-sent events on the turn stream. */
export type TurnEvent =
  | { type: 'user'; message: Message }
  | { type: 'delta'; text: string }
  | { type: 'done'; message: Message }
  | { type: 'error'; error: string };

/** Envelope for every JSON response. */
export type ApiResponse<T> = { success: true; data: T } | { success: false; error: string };

export const LIMITS = {
  turnTextMax: 2000,
  titleMax: 80,
  /** Base64 characters; about 300 KB of JPEG. */
  frameDataMax: 400_000,
  historyTurns: 40,
} as const;
