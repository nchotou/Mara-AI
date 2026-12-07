import type { Persona } from '../../../shared/personas.ts';
import type { AgentProfile } from '../../../shared/types.ts';
import type { MouthShape } from '../../../shared/visemes.ts';
import type { AvatarMood } from '../../components/AvatarFace.tsx';
import { AvatarRenderer } from '../../components/AvatarRenderer.tsx';
import { Icon } from '../../components/Icon.tsx';
import { formatDuration } from '../../lib/format.ts';
import type { CallState } from '../state.ts';
import { isReplying, remainingMs } from '../state.ts';
import { Composer } from './TranscriptPanel.tsx';

interface AmbientHudViewProps {
  agent: AgentProfile;
  persona: Persona;
  state: CallState;
  mood: AvatarMood;
  getMouth: () => MouthShape;
  phaseLabel: string;
  micLevel: number;
  switcher: React.ReactNode;
  killSwitch: React.ReactNode;
  approvals: React.ReactNode;
  onToggleMic: () => void;
  onInterrupt: () => void;
  onSend: (text: string) => void;
  onEnd: () => void;
}

export function AmbientHudView(props: AmbientHudViewProps) {
  const { agent, persona, state, mood, getMouth, phaseLabel, micLevel, switcher, killSwitch, approvals, onToggleMic, onInterrupt, onSend, onEnd } = props;
  const lastLine = state.interim || state.caption || state.transcript.at(-1)?.text || agent.greeting;

  return (
    <div className="hud-shell">
      <div className="hud-top">
        <span className="hud-badge">Ambient HUD · Tier {agent.maxAutonomyTier}</span>
        {switcher}
        {killSwitch}
      </div>
      {approvals}

      <section className="hud-card" aria-label="Ambient assistant overlay">
        <header className="hud-card__head">
          <div className={`hud-avatar portrait--${state.phase}`}>
            <AvatarRenderer agent={agent} persona={persona} mood={mood} getMouth={getMouth} label={`${persona.name} ambient avatar`} />
          </div>
          <div className="hud-card__meta">
            <h1>{agent.name}</h1>
            <p className="hud-card__role">{agent.role}</p>
            <div className="hud-card__status">
              <span className={`phase phase--${state.phase}`}>
                <span className="phase__dot" aria-hidden="true" />
                {phaseLabel}
              </span>
              <span className="hud-clock">{formatDuration(remainingMs(state))}</span>
            </div>
          </div>
        </header>

        <div className="hud-caption" role="status">
          <span className="hud-caption__speaker">{state.interim ? 'You' : agent.name}</span>
          <p>{lastLine}</p>
        </div>

        <div className="hud-actions">
          <button
            type="button"
            className={`button button--small ${state.micMuted ? 'button--quiet' : 'button--primary'}`}
            onClick={onToggleMic}
            style={{ opacity: state.micMuted ? 0.78 : 0.9 + Math.min(0.1, micLevel * 0.2) }}
          >
            <Icon name={state.micMuted ? 'micOff' : 'mic'} size={16} />
            {state.micMuted ? 'Unmute' : 'Mic On'}
          </button>
          <button
            type="button"
            className="button button--quiet button--small"
            disabled={!isReplying(state)}
            onClick={onInterrupt}
          >
            <Icon name="stop" size={16} />
            Stop
          </button>
          <button type="button" className="button button--danger button--small" onClick={onEnd}>
            <Icon name="hangUp" size={16} />
            End
          </button>
        </div>

        <Composer personaName={agent.name} disabled={state.phase === 'ended'} focusRequests={0} onSend={onSend} />
      </section>
    </div>
  );
}
