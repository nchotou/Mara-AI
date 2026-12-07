import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Persona } from '../../../shared/personas.ts';
import { isVoiceInputSupported } from '../../call/adapters/recognizer.ts';
import { createBrowserSpeaker, isVoiceOutputSupported } from '../../call/adapters/speaker.ts';
import { mediaProblemCopy } from '../../call/devices.ts';
import type { Speaker } from '../../call/ports.ts';
import { LevelMeter } from '../../components/bits.tsx';
import { VideoPreview } from '../../components/VideoPreview.tsx';
import { useMedia } from '../../hooks/useMedia.ts';
import { ApiError } from '../../lib/api.ts';
import { api } from '../../lib/client.ts';
import { errorCopy } from '../../lib/format.ts';
import type { Prefs } from '../../lib/prefs.ts';

interface CheckRowProps {
  title: string;
  actionLabel: string;
  onAction: () => void;
  busy?: boolean;
  children: ReactNode;
}

function CheckRow({ title, actionLabel, onAction, busy, children }: CheckRowProps) {
  return (
    <li className="check-row">
      <div className="check-row__text">
        <h3>{title}</h3>
        <div className="check-row__result" role="status">
          {children}
        </div>
      </div>
      <button className="button button--quiet button--small" type="button" onClick={onAction} disabled={busy}>
        {actionLabel}
      </button>
    </li>
  );
}

type SoundState = 'idle' | 'playing' | 'played';
type PingState = { status: 'idle' } | { status: 'testing' } | { status: 'ok'; ms: number } | { status: 'failed'; code: string };

/** Plays a line in the persona's voice, so the caller can check their speakers. */
function useSoundTest(persona: Persona): [SoundState, () => void] {
  const [sound, setSound] = useState<SoundState>('idle');
  const speaker = useRef<Speaker | null>(null);

  useEffect(() => () => speaker.current?.cancel(), []);

  const play = (): void => {
    speaker.current?.cancel();
    speaker.current = createBrowserSpeaker(persona.voice)({
      onSentenceStart: () => setSound('playing'),
      onBoundary: () => {},
      onSentenceEnd: () => setSound('played'),
    });
    speaker.current.speak(`This is ${persona.name}. If you can hear me, your sound is working.`);
  };
  return [sound, play];
}

const SOUND_COPY: Readonly<Record<SoundState, string>> = {
  idle: 'Plays one line in the persona’s voice.',
  playing: 'Playing…',
  played: 'Did you hear that? If not, check your volume and which speakers your device is using.',
};

function pingCopy(ping: PingState): string {
  if (ping.status === 'testing') return 'Testing…';
  if (ping.status === 'ok') return `The server answered in ${ping.ms} ms.${ping.ms > 400 ? ' That is slow; replies may lag.' : ''}`;
  if (ping.status === 'failed') return errorCopy(ping.code);
  return 'Measures the round trip to the Tandem server.';
}

interface DiagnosticsProps {
  persona: Persona;
  prefs: Prefs;
}

/** Self-serve checks for the things that most often go wrong on a call. */
export function Diagnostics({ persona, prefs }: DiagnosticsProps) {
  const [testingMic, setTestingMic] = useState(false);
  const [testingCamera, setTestingCamera] = useState(false);
  const [ping, setPing] = useState<PingState>({ status: 'idle' });
  const [sound, playSound] = useSoundTest(persona);
  const media = useMedia({ mic: testingMic, camera: testingCamera, micDeviceId: prefs.micDeviceId, cameraDeviceId: prefs.cameraDeviceId });

  const testConnection = async (): Promise<void> => {
    setPing({ status: 'testing' });
    try {
      setPing({ status: 'ok', ms: await api.ping() });
    } catch (error) {
      setPing({ status: 'failed', code: error instanceof ApiError ? error.code : 'network' });
    }
  };

  return (
    <ul className="check-list">
      <CheckRow title="Microphone" actionLabel={testingMic ? 'Stop' : 'Check microphone'} onAction={() => setTestingMic((on) => !on)}>
        {!testingMic && <p>Shows a live level so you can see that Tandem hears you.</p>}
        {testingMic && media.micProblem && <p>{mediaProblemCopy(media.micProblem, 'microphone')}</p>}
        {testingMic && !media.micProblem && (
          <>
            <LevelMeter level={media.level} />
            <p>{media.micStream ? 'Say something. The bars should move.' : 'Waiting for your browser’s permission…'}</p>
          </>
        )}
      </CheckRow>

      <CheckRow title="Camera" actionLabel={testingCamera ? 'Stop' : 'Check camera'} onAction={() => setTestingCamera((on) => !on)}>
        {!testingCamera && <p>Shows your camera preview. Nothing is sent anywhere.</p>}
        {testingCamera && media.cameraProblem && <p>{mediaProblemCopy(media.cameraProblem, 'camera')}</p>}
        {testingCamera && media.cameraStream && <VideoPreview className="check-row__video" stream={media.cameraStream} label="Your camera preview" />}
      </CheckRow>

      <CheckRow title="Sound" actionLabel="Test sound" onAction={playSound} busy={sound === 'playing'}>
        <p>{isVoiceOutputSupported() ? SOUND_COPY[sound] : 'This browser has no speech voice, so replies appear as captions only.'}</p>
      </CheckRow>

      <CheckRow title="Connection" actionLabel="Test connection" onAction={() => void testConnection()} busy={ping.status === 'testing'}>
        <p>{pingCopy(ping)}</p>
      </CheckRow>

      <li className="check-row">
        <div className="check-row__text">
          <h3>Voice input</h3>
          <p className="check-row__result">
            {isVoiceInputSupported()
              ? 'This browser can turn your speech into text.'
              : 'This browser cannot turn speech into text, so you will type during calls. Chrome and Edge support voice.'}
          </p>
        </div>
      </li>
    </ul>
  );
}
