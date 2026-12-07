import { isInterruption, isLikelyEcho } from '../../shared/echo.ts';
import type { Persona } from '../../shared/personas.ts';
import { flushSpeakable } from '../../shared/sentences.ts';
import type { CameraFrame, ConversationDetail, InterruptedTurn, ToolExecutionRecord, TurnRequest } from '../../shared/types.ts';
import type { MouthShape } from '../../shared/visemes.ts';
import type { Api } from '../lib/api.ts';
import type { RecognizerFactory, SpeakerFactory } from './ports.ts';
import { createSpeechTracker } from './speechTracker.ts';
import { callReducer, createCallState, EXTENSION_MS, isReplying } from './state.ts';
import type { CallAction, CallState, EndReason } from './state.ts';
import { createTurnRunner } from './turnRunner.ts';

/**
 * Runs one live call: listens, sends each thing the caller says, speaks the
 * reply as it streams in, and handles the caller cutting in.
 */

/** Quiet after a phrase before it is sent, so a mid-thought pause does not split a turn. */
export const END_OF_TURN_MS = 900;
/** Listening this long with nothing heard raises the "can't hear you" notice. */
export const SILENCE_NOTICE_MS = 25_000;
/** The microphone can still be picking up the persona's voice this long after it stops. */
export const ECHO_TAIL_MS = 1_500;
/** How long a hang-up waits for the server before reporting that the end was not confirmed. */
export const END_CONFIRM_MS = 8_000;
const TICK_MS = 1_000;

export interface EngineDeps {
  conversation: ConversationDetail;
  persona: Persona;
  api: Pick<Api, 'streamTurn' | 'endConversation'>;
  createSpeaker: SpeakerFactory;
  createRecognizer: RecognizerFactory;
  /** A still from the caller's camera, or null when there is nothing to send. */
  captureFrame: () => CameraFrame | null;
  sessionMinutes: number;
  micMuted: boolean;
  cameraOn: boolean;
  /** Whether speaking over the persona cuts them off. */
  voiceInterrupt: boolean;
  onToolEvent?: (execution: ToolExecutionRecord) => void;
  newId?: () => string;
}

export interface CallEngine {
  getState(): CallState;
  subscribe(listener: (state: CallState) => void): () => void;
  start(): void;
  /** Sends typed words as the caller's turn, cutting off any reply in progress. */
  sendText(text: string): void;
  /** Stops the reply in progress and goes back to listening. */
  interrupt(): void;
  setMicMuted(muted: boolean): void;
  setCameraOn(on: boolean): void;
  setOnline(online: boolean): void;
  extend(): void;
  /**
   * Ends the call. Resolves false if the server could not be told. Asking
   * again, during or after, gives the answer the first hang-up got.
   */
  end(reason?: EndReason): Promise<boolean>;
  /** Stops everything without ending the conversation, for leaving the page. */
  dispose(): void;
  mouth(): MouthShape;
}

function isFreshCall(conversation: ConversationDetail): boolean {
  return conversation.messages.length === 1 && conversation.messages[0]?.role === 'assistant';
}

export function createCallEngine(deps: EngineDeps): CallEngine {
  const { conversation, api } = deps;
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const listeners = new Set<(state: CallState) => void>();
  const tracker = createSpeechTracker(deps.persona.voice.rate);
  const turns = createTurnRunner((body, options) => api.streamTurn(conversation.id, body, options));

  let queuedSentences = 0;
  let utterance = '';
  /**
   * How much of a cut-off reply was heard, kept until a turn carrying it has
   * reached the server; a turn that fails on the way must not lose it.
   */
  let cutShort: InterruptedTurn | null = null;
  /**
   * Whether the server is known to hold the turn behind the reply in progress.
   * Until it is, its newest stored reply is an older one that was heard in
   * full, so nothing may be reported as cut off.
   */
  let replyOnServer = false;
  let commitTimer: ReturnType<typeof setTimeout> | undefined;
  let tickTimer: ReturnType<typeof setInterval> | undefined;
  let lastHeardAt = Date.now();
  let echoGuardUntil = 0;
  let disposed = false;
  let ending: Promise<boolean> | null = null;

  const dispatch = (action: CallAction): void => {
    const next = callReducer(state, action);
    if (next === state) return;
    state = next;
    listeners.forEach((listener) => listener(state));
  };

  /** Speech has stopped and no more is coming: back to listening. */
  const settleIfQuiet = (): void => {
    if (queuedSentences > 0 || turns.inFlight || state.phase === 'ended') return;
    echoGuardUntil = Date.now() + ECHO_TAIL_MS;
    lastHeardAt = Date.now();
    if (state.phase === 'speaking') dispatch({ type: 'speech_finished' });
  };

  const speaker = deps.createSpeaker({
    onSentenceStart(sentence, audible) {
      tracker.sentenceStarted(sentence, Date.now());
      dispatch({ type: 'speech_started', sentence, audible });
    },
    onBoundary: (charIndex) => tracker.boundary(charIndex, Date.now()),
    onSentenceEnd() {
      tracker.sentenceEnded();
      queuedSentences = Math.max(0, queuedSentences - 1);
      settleIfQuiet();
    },
  });

  const say = (sentence: string): void => {
    queuedSentences += 1;
    speaker.speak(sentence);
  };

  /** How much of the reply in progress was heard, or null when the server holds nothing of it to trim. */
  const heardSoFar = (): InterruptedTurn | null => (replyOnServer ? { heardText: tracker.heardText(Date.now()) } : null);

  /** Stops the reply in progress and remembers how much of it was heard. */
  const cutIn = (): void => {
    const heardText = tracker.heardText(Date.now());
    // With nothing of this reply on the server, an earlier report still waiting to be sent stands.
    cutShort = heardSoFar() ?? cutShort;
    speaker.cancel();
    turns.abort();
    queuedSentences = 0;
    tracker.stop();
    lastHeardAt = Date.now();
    dispatch({ type: 'interrupted', heardText });
  };

  const submit = (rawText: string): void => {
    const text = rawText.trim();
    if (!text || state.phase === 'ended' || state.phase === 'connecting' || disposed) return;
    if (isReplying(state)) cutIn();
    // Whatever was said and is still waiting out the end-of-turn pause is replaced by this turn.
    clearTimeout(commitTimer);
    utterance = '';
    const localId = newId();
    dispatch({ type: 'user_said', localId, text });
    tracker.begin();
    const frame = state.cameraOn ? deps.captureFrame() : null;
    const body: TurnRequest = { text, ...(frame ? { frame } : {}), ...(cutShort ? { interrupted: cutShort } : {}) };
    replyOnServer = false;
    turns.run(body, {
      onUserSaved(message) {
        replyOnServer = true;
        cutShort = null;
        dispatch({ type: 'user_saved', localId, message });
      },
      onDelta: (delta) => dispatch({ type: 'reply_delta', text: delta }),
      onToolEvent: (execution) => deps.onToolEvent?.(execution),
      onSentence: say,
      onReplySaved: (message) => dispatch({ type: 'reply_saved', message }),
      onFailed: (error) => dispatch({ type: 'turn_failed', error }),
      onSettled: settleIfQuiet,
    });
  };

  const commitUtterance = (): void => {
    const text = utterance;
    utterance = '';
    submit(text);
  };

  /** Decides whether speech heard right now is the caller, and makes room for it if so. */
  const acceptSpeech = (text: string): boolean => {
    if (!text.trim() || state.micMuted || state.phase === 'ended' || state.phase === 'connecting') return false;
    const spoken = tracker.recentText();
    if (isReplying(state)) {
      if (!deps.voiceInterrupt || !isInterruption(text, spoken)) return false;
      cutIn();
    } else if (Date.now() < echoGuardUntil && isLikelyEcho(text, spoken)) {
      return false;
    }
    lastHeardAt = Date.now();
    clearTimeout(commitTimer);
    return true;
  };

  const recognizer = deps.createRecognizer({
    onInterim(text) {
      if (acceptSpeech(text)) dispatch({ type: 'heard_interim', text: `${utterance} ${text}`.trim() });
    },
    onFinal(text) {
      if (!acceptSpeech(text)) return;
      utterance = `${utterance} ${text}`.trim();
      dispatch({ type: 'heard_interim', text: utterance });
      commitTimer = setTimeout(commitUtterance, END_OF_TURN_MS);
    },
    onProblem: (problem) => dispatch({ type: 'voice_input', status: problem }),
  });

  let state = createCallState({
    messages: conversation.messages,
    now: Date.now(),
    sessionMs: deps.sessionMinutes * 60_000,
    micMuted: deps.micMuted,
    cameraOn: deps.cameraOn,
    voiceInput: recognizer.supported ? 'ready' : 'unsupported',
  });

  const stopEverything = (): void => {
    clearTimeout(commitTimer);
    clearInterval(tickTimer);
    speaker.cancel();
    recognizer.stop();
    turns.abort();
    queuedSentences = 0;
    tracker.stop();
  };

  /** Tells the server the call is over. False if it did not answer in time or at all. */
  const confirmEnd = (unheard: InterruptedTurn | null): Promise<boolean> =>
    new Promise((resolve) => {
      const giveUp = setTimeout(() => resolve(false), END_CONFIRM_MS);
      api
        .endConversation(conversation.id, unheard ?? undefined)
        // The caller has already left; the page they land on says when the end was not confirmed.
        .then(
          () => true,
          () => false,
        )
        .then((confirmed) => {
          clearTimeout(giveUp);
          resolve(confirmed);
        });
    });

  const end = (reason: EndReason = 'hangup'): Promise<boolean> => {
    if (ending) return ending;
    if (disposed) return Promise.resolve(true);
    // Leaving mid-reply is a cut-off like any other: the transcript keeps only what was heard.
    const unheard = (isReplying(state) ? heardSoFar() : null) ?? cutShort;
    cutShort = null;
    stopEverything();
    dispatch({ type: 'ended', reason, now: Date.now() });
    ending = confirmEnd(unheard);
    return ending;
  };

  const tick = (): void => {
    const now = Date.now();
    dispatch({ type: 'tick', now });
    if (now >= state.endsAt) return void end('timeout');
    const waiting = state.phase === 'listening' && !state.micMuted && state.voiceInput === 'ready';
    if (waiting && now - lastHeardAt >= SILENCE_NOTICE_MS) dispatch({ type: 'hearing', status: 'silent' });
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      if (state.phase !== 'connecting' || disposed) return;
      dispatch({ type: 'started' });
      lastHeardAt = Date.now();
      tickTimer = setInterval(tick, TICK_MS);
      if (!state.micMuted) recognizer.start();
      if (!isFreshCall(conversation)) return;
      replyOnServer = true;
      tracker.begin();
      flushSpeakable(conversation.messages[0]?.text ?? '').forEach(say);
    },
    sendText: submit,
    interrupt() {
      if (isReplying(state)) cutIn();
    },
    setMicMuted(muted) {
      if (state.phase === 'ended' || muted === state.micMuted) return;
      dispatch({ type: 'mic_muted', muted });
      lastHeardAt = Date.now();
      if (muted) recognizer.stop();
      else recognizer.start();
    },
    setCameraOn: (on) => dispatch({ type: 'camera_set', on }),
    setOnline: (online) => dispatch({ type: 'online', online }),
    extend: () => dispatch({ type: 'extended', ms: EXTENSION_MS }),
    end,
    dispose() {
      if (disposed) return;
      disposed = true;
      stopEverything();
      listeners.clear();
    },
    mouth: () => tracker.mouthAt(Date.now()),
  };
}
