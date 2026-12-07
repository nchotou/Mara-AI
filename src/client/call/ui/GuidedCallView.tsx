import type { Persona } from '../../../shared/personas.ts';
import type { AgentProfile } from '../../../shared/types.ts';
import type { MouthShape } from '../../../shared/visemes.ts';
import type { AvatarMood } from '../../components/AvatarFace.tsx';
import { AvatarRenderer } from '../../components/AvatarRenderer.tsx';
import { Icon } from '../../components/Icon.tsx';
import type { CallState } from '../state.ts';
import { isReplying } from '../state.ts';
import { Composer } from './TranscriptPanel.tsx';

interface GuidedCallViewProps {
  agent: AgentProfile;
  persona: Persona;
  state: CallState;
  mood: AvatarMood;
  getMouth: () => MouthShape;
  switcher: React.ReactNode;
  killSwitch: React.ReactNode;
  approvals: React.ReactNode;
  onToggleMic: () => void;
  onInterrupt: () => void;
  onSend: (text: string) => void;
  onEnd: () => void;
}

const STARTER_PROMPTS = [
  'Help me plan my top 3 priorities for today.',
  'Draft a clear, friendly follow-up email for me.',
  'Summarize what we talked about and remember my goal.',
];

export function GuidedCallView(props: GuidedCallViewProps) {
  const { agent, persona, state, mood, getMouth, switcher, killSwitch, approvals, onToggleMic, onInterrupt, onSend, onEnd } = props;
  const latestReply = state.caption || [...state.transcript].reverse().find((line) => line.role === 'assistant')?.text || agent.greeting;

  return (
    <div className="guided-shell">
      <header className="guided-top">
        <div>
          <span className="hud-badge">Guided Mode · Simple Controls</span>
        </div>
        {switcher}
        {killSwitch}
      </header>
      {approvals}

      <main className="guided-card">
        <div className={`guided-avatar portrait--${state.phase}`}>
          <AvatarRenderer agent={agent} persona={persona} mood={mood} getMouth={getMouth} label={agent.name} />
        </div>
        <h1>Talking with {agent.name}</h1>
        <p className="guided-role">{agent.tagline}</p>

        <div className="guided-bubble" role="status">
          {state.interim ? `You: "${state.interim}"` : latestReply}
        </div>

        <div className="guided-chips" aria-label="Quick ideas to say or click">
          {STARTER_PROMPTS.map((prompt) => (
            <button key={prompt} type="button" className="guided-chip" disabled={state.phase === 'ended'} onClick={() => onSend(prompt)}>
              {prompt}
            </button>
          ))}
        </div>

        <div className="guided-controls">
          <button
            type="button"
            className={`button button--large ${state.micMuted ? 'button--quiet' : 'button--primary'}`}
            onClick={onToggleMic}
          >
            <Icon name={state.micMuted ? 'micOff' : 'mic'} size={20} />
            {state.micMuted ? 'Turn Microphone On' : 'Microphone Listening'}
          </button>
          {isReplying(state) && (
            <button type="button" className="button button--quiet button--large" onClick={onInterrupt}>
              <Icon name="stop" size={20} />
              Pause {agent.name}
            </button>
          )}
          <button type="button" className="button button--danger button--large" onClick={onEnd}>
            <Icon name="hangUp" size={20} />
            Finish & Save
          </button>
        </div>

        <div className="guided-type">
          <Composer personaName={agent.name} disabled={state.phase === 'ended'} focusRequests={0} onSend={onSend} />
        </div>
      </main>
    </div>
  );
}
