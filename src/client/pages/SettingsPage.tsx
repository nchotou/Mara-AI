import { getPersona, isPersonaId, PERSONAS } from '../../shared/personas.ts';
import type { BrainStatus } from '../../shared/types.ts';
import { BrainChip, ErrorNote, LoadingNote, Switch } from '../components/bits.tsx';
import { useLoad } from '../hooks/useLoad.ts';
import { usePrefs } from '../hooks/usePrefs.ts';
import { useTitle } from '../hooks/useTitle.ts';
import { api } from '../lib/client.ts';
import { Diagnostics } from './settings/Diagnostics.tsx';

interface BrainSectionProps {
  brain: BrainStatus;
}

function BrainSection({ brain }: BrainSectionProps) {
  return (
    <>
      <BrainChip brain={brain} />
      <p>{brain.note}</p>
      {brain.provider === 'scripted' && (
        <div className="howto">
          <p>To have real conversations, give the Tandem server access to Claude, then restart it:</p>
          <ol>
            <li>
              Sign in from a terminal with <code>ant auth login</code>, or
            </li>
            <li>
              put <code>ANTHROPIC_API_KEY=…</code> in a <code>.env</code> file next to <code>package.json</code>.
            </li>
          </ol>
          <p>
            The model is set with <code>TANDEM_MODEL</code>.
          </p>
        </div>
      )}
    </>
  );
}

export function SettingsPage() {
  useTitle('Settings');
  const [prefs, updatePrefs] = usePrefs();
  const { state, reload } = useLoad(() => api.status(), 'status');
  const persona = getPersona(prefs.personaId);

  return (
    <div className="page--narrow settings">
      <h1 className="display display--medium">Settings</h1>

      <section aria-labelledby="brain-title">
        <h2 id="brain-title" className="section-title">
          Who is answering
        </h2>
        {state.status === 'loading' && <LoadingNote label="Asking the server…" />}
        {state.status === 'error' && <ErrorNote code={state.code} onRetry={reload} />}
        {state.status === 'ready' && <BrainSection brain={state.data.brain} />}
      </section>

      <section aria-labelledby="checks-title">
        <h2 id="checks-title" className="section-title">
          Check your setup
        </h2>
        <Diagnostics persona={persona} prefs={prefs} />
      </section>

      <section aria-labelledby="prefs-title">
        <h2 id="prefs-title" className="section-title">
          During a call
        </h2>
        <div className="stack">
          <Switch checked={prefs.captions} onChange={(captions) => updatePrefs({ captions })} label="Show captions" hint="Subtitles for what is being said, on both sides." />
          <Switch
            checked={prefs.voiceInterrupt}
            onChange={(voiceInterrupt) => updatePrefs({ voiceInterrupt })}
            label="Cut in by speaking"
            hint="Talk over the persona to stop them. Works best with headphones. The Interrupt button and the Esc key always work."
          />
          <label className="field">
            <span className="field__label">Start with</span>
            <select
              value={prefs.personaId}
              onChange={(event) => {
                if (isPersonaId(event.target.value)) updatePrefs({ personaId: event.target.value });
              }}
            >
              {PERSONAS.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.name} — {candidate.tagline}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section aria-labelledby="privacy-title">
        <h2 id="privacy-title" className="section-title">
          What Tandem keeps
        </h2>
        <ul className="plain-list">
          <li>Transcripts are stored in a database file on the machine running the Tandem server. Deleting a conversation removes it from that file.</li>
          <li>There are no accounts. A cookie in this browser marks the conversations as yours, so clearing cookies gives up access to them.</li>
          <li>Audio never leaves your browser as audio. Speech is turned into text by your browser’s own speech service, which may be run by its vendor.</li>
          <li>Camera frames are sent only while the camera is on and a Claude model is connected. They are passed to the model and not stored.</li>
          <li>With a Claude model connected, what you say (and any camera frame) is sent to Anthropic’s API to produce the reply.</li>
        </ul>
      </section>
    </div>
  );
}
