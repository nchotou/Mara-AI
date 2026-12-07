import type { Recognizer, RecognizerEvents, RecognizerFactory } from '../ports.ts';

/**
 * Speech-to-text through the browser's Web Speech API (Chrome, Edge, Safari).
 * The browser stops recognising after a stretch of silence, so this restarts
 * it for as long as the call wants to listen.
 */

interface RecognitionAlternative {
  transcript: string;
}

interface RecognitionResult {
  isFinal: boolean;
  [index: number]: RecognitionAlternative | undefined;
}

interface RecognitionResultEvent {
  resultIndex: number;
  results: { length: number; [index: number]: RecognitionResult | undefined };
}

interface RecognitionErrorEvent {
  error: string;
}

interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}

type RecognitionConstructor = new () => Recognition;

const RESTART_MS = 250;
const MAX_RESTART_MS = 4_000;
/** Consecutive service failures before giving up on voice input. */
const MAX_NETWORK_FAILURES = 4;
const BLOCKED_ERRORS: ReadonlySet<string> = new Set(['not-allowed', 'service-not-allowed', 'audio-capture']);

function findConstructor(): RecognitionConstructor | null {
  const scope = globalThis as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

export function isVoiceInputSupported(): boolean {
  return findConstructor() !== null;
}

function readResults(event: RecognitionResultEvent, events: RecognizerEvents): void {
  let interim = '';
  for (let index = event.resultIndex; index < event.results.length; index += 1) {
    const result = event.results[index];
    const transcript = result?.[0]?.transcript ?? '';
    if (result?.isFinal) events.onFinal(transcript.trim());
    else interim += transcript;
  }
  if (interim.trim()) events.onInterim(interim.trim());
}

export const createBrowserRecognizer: RecognizerFactory = (events: RecognizerEvents): Recognizer => {
  const Recognition = findConstructor();
  let wanted = false;
  let active: Recognition | null = null;
  let restartTimer: ReturnType<typeof setTimeout> | undefined;
  let networkFailures = 0;

  const giveUp = (problem: 'blocked' | 'network'): void => {
    wanted = false;
    events.onProblem(problem);
  };

  const begin = (): void => {
    if (!Recognition || !wanted || active) return;
    const recognition = new Recognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = navigator.language || 'en-US';
    recognition.onresult = (event) => {
      networkFailures = 0;
      readResults(event, events);
    };
    recognition.onerror = (event) => {
      if (BLOCKED_ERRORS.has(event.error)) return giveUp('blocked');
      if (event.error !== 'network') return;
      networkFailures += 1;
      if (networkFailures >= MAX_NETWORK_FAILURES) giveUp('network');
    };
    recognition.onend = () => {
      if (active === recognition) active = null;
      if (!wanted) return;
      const delay = Math.min(MAX_RESTART_MS, RESTART_MS * 2 ** networkFailures);
      restartTimer = setTimeout(begin, delay);
    };
    try {
      recognition.start();
      active = recognition;
    } catch {
      // start() throws if the browser has not finished stopping the last session; try again shortly.
      restartTimer = setTimeout(begin, RESTART_MS);
    }
  };

  return {
    supported: Recognition !== null,
    start() {
      wanted = true;
      networkFailures = 0;
      begin();
    },
    stop() {
      wanted = false;
      clearTimeout(restartTimer);
      active?.abort();
      active = null;
    },
  };
};
