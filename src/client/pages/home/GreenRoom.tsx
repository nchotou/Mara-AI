import type { Persona } from '../../../shared/personas.ts';
import type { BrainStatus } from '../../../shared/types.ts';
import { isVoiceInputSupported } from '../../call/adapters/recognizer.ts';
import { mediaProblemCopy } from '../../call/devices.ts';
import { BrainChip, ErrorNote, LevelMeter, Switch } from '../../components/bits.tsx';
import { Icon } from '../../components/Icon.tsx';
import { personaStyle } from '../../components/personaStyle.ts';
import { VideoPreview } from '../../components/VideoPreview.tsx';
import type { MediaState } from '../../hooks/useMedia.ts';
import type { UpdatePrefs } from '../../hooks/usePrefs.ts';
import type { Prefs } from '../../lib/prefs.ts';

interface GreenRoomProps {
  persona: Persona;
  prefs: Prefs;
  updatePrefs: UpdatePrefs;
  media: MediaState;
  /** The caller has asked to test their devices. */
  checking: boolean;
  onToggleCheck: () => void;
  /** Null until the server has said which brain is answering. */
  brain: BrainStatus | null;
  /** Why that could not be found out, if it could not. */
  brainError: string | null;
  onRetryBrain: () => void;
  starting: boolean;
  startError: string | null;
  onStart: () => void;
}

interface DeviceSelectProps {
  label: string;
  devices: readonly MediaDeviceInfo[];
  value: string | null;
  onChange: (deviceId: string | null) => void;
}

function DeviceSelect({ label, devices, value, onChange }: DeviceSelectProps) {
  if (devices.length < 2) return null;
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      <select value={value ?? ''} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">System default</option>
        {devices.map((device, index) => (
          <option key={device.deviceId} value={device.deviceId}>
            {device.label || `${label} ${index + 1}`}
          </option>
        ))}
      </select>
    </label>
  );
}

type MicCheckProps = Pick<GreenRoomProps, 'media' | 'checking' | 'onToggleCheck' | 'prefs' | 'updatePrefs'>;

function MicCheckResult({ media, prefs, updatePrefs }: Pick<MicCheckProps, 'media' | 'prefs' | 'updatePrefs'>) {
  if (media.micProblem) {
    return (
      <p className="notice notice--problem" role="alert">
        {mediaProblemCopy(media.micProblem, 'microphone')}
      </p>
    );
  }
  return (
    <>
      <LevelMeter level={media.level} />
      <p className="hint">{media.micStream ? 'Say something. The bars should move.' : 'Waiting for your browser’s permission…'}</p>
      <DeviceSelect label="Microphone" devices={media.devices.mics} value={prefs.micDeviceId} onChange={(micDeviceId) => updatePrefs({ micDeviceId })} />
    </>
  );
}

/** One button starts and stops the check, so it stays put (and keeps focus) whatever the result. */
function MicCheck({ media, checking, onToggleCheck, prefs, updatePrefs }: MicCheckProps) {
  return (
    <div className="check">
      <button className="button button--quiet" type="button" aria-pressed={checking} onClick={onToggleCheck}>
        <Icon name="mic" size={18} />
        {checking ? 'Stop checking' : 'Check my microphone'}
      </button>
      {checking ? (
        <MicCheckResult media={media} prefs={prefs} updatePrefs={updatePrefs} />
      ) : (
        <p className="hint">Optional. Your browser asks for the microphone when the call starts either way.</p>
      )}
    </div>
  );
}

/** What the camera switch promises depends on the brain, which may not be known yet. */
function cameraHintFor(personaName: string, brain: BrainStatus | null): string {
  if (!brain) return 'You will see yourself. What else happens depends on which brain is answering.';
  if (brain.provider === 'claude') return `Sends ${personaName} a still frame with each thing you say. Frames are not saved.`;
  return 'You will see yourself, but the demo brain cannot see. Connect a Claude model for sight.';
}

/** The pause before a call: test devices, read what to expect, then start. */
export function GreenRoom(props: GreenRoomProps) {
  const { persona, prefs, updatePrefs, media, checking, onToggleCheck, brain, brainError, onRetryBrain, starting, startError, onStart } = props;
  const cameraHint = cameraHintFor(persona.name, brain);

  return (
    <section className="greenroom" aria-labelledby="greenroom-title" style={personaStyle(persona)}>
      <h2 id="greenroom-title" className="section-title">
        Before you start
      </h2>

      <MicCheck media={media} checking={checking} onToggleCheck={onToggleCheck} prefs={prefs} updatePrefs={updatePrefs} />

      <Switch checked={prefs.cameraOn} onChange={(cameraOn) => updatePrefs({ cameraOn })} label={`Let ${persona.name} see me`} hint={cameraHint} />
      {checking && prefs.cameraOn && media.cameraProblem && (
        <p className="notice notice--problem" role="alert">
          {mediaProblemCopy(media.cameraProblem, 'camera')}
        </p>
      )}
      {checking && prefs.cameraOn && media.cameraStream && (
        <>
          <VideoPreview className="greenroom__preview" stream={media.cameraStream} label="Your camera preview" />
          <DeviceSelect label="Camera" devices={media.devices.cameras} value={prefs.cameraDeviceId} onChange={(cameraDeviceId) => updatePrefs({ cameraDeviceId })} />
        </>
      )}

      {!isVoiceInputSupported() && (
        <p className="notice">This browser cannot turn speech into text, so you will type to {persona.name}. Chrome and Edge support voice.</p>
      )}

      <p className="disclosure">
        {persona.name} is an AI, not a person. Your conversation is saved on this Tandem server so you can read it later, and you can delete it at any
        time.
      </p>
      {brain && <BrainChip brain={brain} />}
      {brainError && <ErrorNote code={brainError} onRetry={onRetryBrain} />}

      {startError && <ErrorNote code={startError} />}
      <button className="button button--primary button--large" type="button" onClick={onStart} disabled={starting}>
        {starting ? 'Starting…' : `Start talking to ${persona.name}`}
        <Icon name="arrow" size={18} />
      </button>
    </section>
  );
}
