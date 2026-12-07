/**
 * What the call engine needs from the browser. The real implementations live
 * in `adapters/`; tests substitute scripted ones.
 */

export interface SpeakerEvents {
  /** `audible` is false when the browser has no working voice and the sentence is only shown. */
  onSentenceStart(sentence: string, audible: boolean): void;
  /** The voice has reached the word at `charIndex` of the current sentence. */
  onBoundary(charIndex: number): void;
  onSentenceEnd(): void;
}

export interface Speaker {
  /** Queues a sentence; sentences are spoken in order. */
  speak(sentence: string): void;
  /** Stops at once and forgets anything queued. No further events fire for it. */
  cancel(): void;
}

export type SpeakerFactory = (events: SpeakerEvents) => Speaker;

export type RecognizerProblem = 'blocked' | 'network';

export interface RecognizerEvents {
  /** Words heard so far in the phrase being spoken; replaced by each update. */
  onInterim(text: string): void;
  /** A finished phrase. */
  onFinal(text: string): void;
  onProblem(problem: RecognizerProblem): void;
}

export interface Recognizer {
  readonly supported: boolean;
  start(): void;
  stop(): void;
}

export type RecognizerFactory = (events: RecognizerEvents) => Recognizer;
