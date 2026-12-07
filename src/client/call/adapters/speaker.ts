import type { PersonaVoice } from '../../../shared/personas.ts';
import { buildVisemeTimeline } from '../../../shared/visemes.ts';
import { pickVoice } from '../devices.ts';
import type { Speaker, SpeakerEvents, SpeakerFactory } from '../ports.ts';

/**
 * Text-to-speech through the browser's speechSynthesis. When the browser has
 * no working voice (or refuses to play one), sentences are "spoken" silently
 * for their estimated length instead, so captions and the face keep working.
 */

/** A voice that has not started by now is treated as unavailable. */
const START_TIMEOUT_MS = 1_800;
/** After a failure, stay silent this long before trying the voice again. */
const RETRY_VOICE_AFTER_MS = 15_000;
const SILENT_TAIL_MS = 180;
/** Upper bound on one sentence, in case the browser never reports its end. */
const END_SLACK_MS = 6_000;
const SPEECH_LANGUAGE = 'en';

export function isVoiceOutputSupported(): boolean {
  return 'speechSynthesis' in globalThis && 'SpeechSynthesisUtterance' in globalThis;
}

export function createBrowserSpeaker(voice: PersonaVoice): SpeakerFactory {
  return (events: SpeakerEvents): Speaker => {
    const synth = isVoiceOutputSupported() ? globalThis.speechSynthesis : null;
    let queue: readonly string[] = [];
    let busy = false;
    /** Bumped on cancel so callbacks from abandoned sentences are ignored. */
    let generation = 0;
    let silentUntil = 0;
    let timers: ReadonlyArray<ReturnType<typeof setTimeout>> = [];

    const clearTimers = (): void => {
      timers.forEach(clearTimeout);
      timers = [];
    };
    const later = (run: () => void, ms: number): void => {
      timers = [...timers, setTimeout(run, ms)];
    };
    const estimateMs = (sentence: string): number => buildVisemeTimeline(sentence, voice.rate).durationMs;

    const finish = (token: number): void => {
      if (token !== generation) return;
      clearTimers();
      events.onSentenceEnd();
      next();
    };

    const speakSilently = (sentence: string, token: number): void => {
      events.onSentenceStart(sentence, false);
      later(() => finish(token), estimateMs(sentence) + SILENT_TAIL_MS);
    };

    const speakAloud = (engine: SpeechSynthesis, sentence: string, token: number): void => {
      const utterance = new SpeechSynthesisUtterance(sentence);
      const chosen = pickVoice(engine.getVoices(), voice.preferred, SPEECH_LANGUAGE);
      if (chosen) utterance.voice = chosen;
      utterance.lang = chosen?.lang ?? 'en-US';
      utterance.rate = voice.rate;
      utterance.pitch = voice.pitch;
      let started = false;
      let abandoned = false;

      const fallBack = (): void => {
        if (abandoned || started || token !== generation) return;
        abandoned = true;
        silentUntil = Date.now() + RETRY_VOICE_AFTER_MS;
        clearTimers();
        engine.cancel();
        speakSilently(sentence, token);
      };

      utterance.onstart = () => {
        if (abandoned || token !== generation) return;
        started = true;
        clearTimers();
        events.onSentenceStart(sentence, true);
        later(() => finish(token), estimateMs(sentence) * 2.5 + END_SLACK_MS);
      };
      utterance.onboundary = (event) => {
        if (started && !abandoned && token === generation) events.onBoundary(event.charIndex);
      };
      utterance.onend = () => {
        if (abandoned) return;
        if (started) finish(token);
        else fallBack();
      };
      utterance.onerror = () => {
        if (abandoned) return;
        if (started) finish(token);
        else fallBack();
      };

      later(fallBack, START_TIMEOUT_MS);
      engine.speak(utterance);
    };

    function next(): void {
      const sentence = queue[0];
      if (sentence === undefined) {
        busy = false;
        return;
      }
      queue = queue.slice(1);
      busy = true;
      if (synth && Date.now() >= silentUntil) speakAloud(synth, sentence, generation);
      else speakSilently(sentence, generation);
    }

    return {
      speak(sentence) {
        queue = [...queue, sentence];
        if (!busy) next();
      },
      cancel() {
        generation += 1;
        queue = [];
        busy = false;
        clearTimers();
        synth?.cancel();
      },
    };
  };
}
