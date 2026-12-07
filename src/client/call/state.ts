import type { Message, Role } from '../../shared/types.ts';

/**
 * Everything the call screen shows, as one value changed only by `callReducer`.
 * The engine decides when things happen; this file decides what they mean.
 */

export type CallPhase = 'connecting' | 'listening' | 'thinking' | 'speaking' | 'ended';
export type EndReason = 'hangup' | 'timeout';
export type Hearing = 'ok' | 'silent';
export type VoiceInput = 'ready' | 'unsupported' | 'blocked' | 'network';

export interface TranscriptEntry {
  id: string;
  /** Fixed for the life of the entry. `id` is not: it changes once the server has stored the line. */
  stableKey: string;
  role: Role;
  text: string;
  /** The caller cut this reply short; `text` is what they heard. */
  interrupted: boolean;
  /** Still arriving, or not yet confirmed by the server. */
  pending: boolean;
}

export interface CallState {
  phase: CallPhase;
  micMuted: boolean;
  cameraOn: boolean;
  voiceInput: VoiceInput;
  transcript: readonly TranscriptEntry[];
  /** What speech recognition has heard of the turn in progress. */
  interim: string;
  /** The sentence the persona is saying right now. */
  caption: string;
  hearing: Hearing;
  /** False while the browser has no working voice, so replies can only be read. */
  voiceAudible: boolean;
  online: boolean;
  /** Error code of the last turn that failed, until the next turn starts. */
  error: string | null;
  startedAt: number;
  endsAt: number;
  now: number;
  endReason: EndReason | null;
}

export type CallAction =
  | { type: 'started' }
  | { type: 'heard_interim'; text: string }
  | { type: 'user_said'; localId: string; text: string }
  | { type: 'user_saved'; localId: string; message: Message }
  | { type: 'reply_delta'; text: string }
  | { type: 'reply_saved'; message: Message }
  | { type: 'turn_failed'; error: string }
  | { type: 'speech_started'; sentence: string; audible: boolean }
  | { type: 'speech_finished' }
  | { type: 'interrupted'; heardText: string }
  | { type: 'mic_muted'; muted: boolean }
  | { type: 'camera_set'; on: boolean }
  | { type: 'voice_input'; status: VoiceInput }
  | { type: 'hearing'; status: Hearing }
  | { type: 'online'; online: boolean }
  | { type: 'tick'; now: number }
  | { type: 'extended'; ms: number }
  | { type: 'ended'; reason: EndReason; now: number };

export const PENDING_REPLY_ID = 'pending-reply';
/** The "session ends in…" prompt appears this long before the end. */
export const ENDING_SOON_MS = 60_000;
/** How much time "Keep going" adds. */
export const EXTENSION_MS = 5 * 60_000;

export interface InitialCall {
  messages: readonly Message[];
  now: number;
  sessionMs: number;
  micMuted: boolean;
  cameraOn: boolean;
  voiceInput: VoiceInput;
}

function toEntry(message: Message, stableKey: string = message.id): TranscriptEntry {
  return { id: message.id, stableKey, role: message.role, text: message.text, interrupted: message.interrupted, pending: false };
}

export function createCallState(initial: InitialCall): CallState {
  return {
    phase: 'connecting',
    micMuted: initial.micMuted,
    cameraOn: initial.cameraOn,
    voiceInput: initial.voiceInput,
    transcript: initial.messages.map((message) => toEntry(message)),
    interim: '',
    caption: '',
    hearing: 'ok',
    voiceAudible: true,
    online: true,
    error: null,
    startedAt: initial.now,
    endsAt: initial.now + initial.sessionMs,
    now: initial.now,
    endReason: null,
  };
}

export function remainingMs(state: CallState): number {
  return Math.max(0, state.endsAt - state.now);
}

export function isEndingSoon(state: CallState): boolean {
  return state.phase !== 'ended' && remainingMs(state) <= ENDING_SOON_MS;
}

/** A reply is being generated or spoken, so new speech would cut across it. */
export function isReplying(state: CallState): boolean {
  return state.phase === 'thinking' || state.phase === 'speaking';
}

/** Swaps in the stored form of the entry known as `id`, which keeps its place and its key. */
function storeEntry(transcript: readonly TranscriptEntry[], id: string, message: Message): TranscriptEntry[] {
  return transcript.map((entry) => (entry.id === id ? toEntry(message, entry.stableKey) : entry));
}

function appendReply(transcript: readonly TranscriptEntry[], text: string): TranscriptEntry[] {
  const last = transcript.at(-1);
  if (last && last.id === PENDING_REPLY_ID) return [...transcript.slice(0, -1), { ...last, text: last.text + text }];
  // A reply always follows the line it answers, so that line's key makes this one unique.
  const stableKey = `reply-to-${last?.stableKey ?? 'start'}`;
  return [...transcript, { id: PENDING_REPLY_ID, stableKey, role: 'assistant', text, interrupted: false, pending: true }];
}

function saveReply(transcript: readonly TranscriptEntry[], message: Message): TranscriptEntry[] {
  const hasPending = transcript.some((entry) => entry.id === PENDING_REPLY_ID);
  return hasPending ? storeEntry(transcript, PENDING_REPLY_ID, message) : [...transcript, toEntry(message)];
}

/** A reply that stops arriving keeps its place under an id no later reply will reuse. */
function settledId(entry: TranscriptEntry, index: number): string {
  return entry.id === PENDING_REPLY_ID ? `${PENDING_REPLY_ID}-${index}` : entry.id;
}

/** A failed turn leaves no entry waiting; a half-arrived reply is kept, marked cut off. */
function settleAfterFailure(transcript: readonly TranscriptEntry[]): TranscriptEntry[] {
  return transcript.map((entry, index) => {
    if (!entry.pending) return entry;
    if (entry.role !== 'assistant') return { ...entry, pending: false };
    return { ...entry, id: settledId(entry, index), pending: false, interrupted: true };
  });
}

/** Cuts the reply in progress down to what was heard, or drops it if nothing was. */
function cutReply(transcript: readonly TranscriptEntry[], heardText: string): TranscriptEntry[] {
  const last = transcript.at(-1);
  if (!last || last.role !== 'assistant') return [...transcript];
  const earlier = transcript.slice(0, -1);
  const collapse = (text: string): string => text.replace(/\s+/g, ' ').trim();
  const heard = collapse(heardText);
  if (!heard) return earlier;
  const collapsed = collapse(last.text);
  const id = settledId(last, earlier.length);
  if (heard === collapsed) return [...earlier, { ...last, id, pending: false }];
  return [...earlier, { ...last, id, text: heard, interrupted: true, pending: false }];
}

function reduceTurn(state: CallState, action: CallAction): CallState | null {
  switch (action.type) {
    case 'heard_interim':
      return { ...state, interim: action.text, hearing: 'ok' };
    case 'user_said': {
      const entry: TranscriptEntry = { id: action.localId, stableKey: action.localId, role: 'user', text: action.text, interrupted: false, pending: true };
      return { ...state, transcript: [...state.transcript, entry], interim: '', phase: 'thinking', error: null, hearing: 'ok' };
    }
    case 'user_saved':
      return { ...state, transcript: storeEntry(state.transcript, action.localId, action.message) };
    case 'reply_delta':
      return { ...state, transcript: appendReply(state.transcript, action.text) };
    case 'reply_saved':
      return { ...state, transcript: saveReply(state.transcript, action.message) };
    case 'turn_failed': {
      const phase = state.phase === 'thinking' ? 'listening' : state.phase;
      return { ...state, transcript: settleAfterFailure(state.transcript), error: action.error, phase };
    }
    case 'speech_started':
      return { ...state, phase: 'speaking', caption: action.sentence, voiceAudible: action.audible };
    case 'speech_finished':
      return { ...state, phase: 'listening', caption: '' };
    case 'interrupted': {
      // The turn behind the reply is over too, so the caller's words stop waiting on it.
      const transcript = cutReply(state.transcript, action.heardText).map((entry) => (entry.pending ? { ...entry, pending: false } : entry));
      return { ...state, transcript, phase: 'listening', caption: '' };
    }
    default:
      return null;
  }
}

function reduceSetting(state: CallState, action: CallAction): CallState | null {
  switch (action.type) {
    case 'started':
      return state.phase === 'connecting' ? { ...state, phase: 'listening' } : state;
    case 'mic_muted':
      return { ...state, micMuted: action.muted, interim: action.muted ? '' : state.interim, hearing: 'ok' };
    case 'camera_set':
      return { ...state, cameraOn: action.on };
    case 'voice_input':
      return { ...state, voiceInput: action.status };
    case 'hearing':
      return state.hearing === action.status ? state : { ...state, hearing: action.status };
    case 'online':
      return state.online === action.online ? state : { ...state, online: action.online };
    case 'tick':
      return { ...state, now: action.now };
    case 'extended':
      return { ...state, endsAt: Math.max(state.endsAt, state.now) + action.ms };
    case 'ended':
      return { ...state, phase: 'ended', endReason: action.reason, now: action.now, interim: '', caption: '' };
    default:
      return null;
  }
}

/** Once a call has ended, nothing changes it. */
export function callReducer(state: CallState, action: CallAction): CallState {
  if (state.phase === 'ended') return state;
  return reduceTurn(state, action) ?? reduceSetting(state, action) ?? state;
}
