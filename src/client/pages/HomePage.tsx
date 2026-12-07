import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { agentToPersona, builtInAgents, PERSONAS } from '../../shared/personas.ts';
import type { Persona } from '../../shared/personas.ts';
import type { AgentProfile } from '../../shared/types.ts';
import { AvatarRenderer } from '../components/AvatarRenderer.tsx';
import { Icon } from '../components/Icon.tsx';
import { InterfaceSwitcher } from '../components/InterfaceSwitcher.tsx';
import { personaStyle } from '../components/personaStyle.ts';
import { useLoad } from '../hooks/useLoad.ts';
import { useMedia } from '../hooks/useMedia.ts';
import { usePrefs } from '../hooks/usePrefs.ts';
import { useTitle } from '../hooks/useTitle.ts';
import { ApiError } from '../lib/api.ts';
import { api } from '../lib/client.ts';
import { paths } from '../lib/routes.ts';
import { GreenRoom } from './home/GreenRoom.tsx';

interface PersonaCardProps {
  agent: AgentProfile;
  persona: Persona;
  selected: boolean;
  onSelect: () => void;
}

function PersonaCard({ agent, persona, selected, onSelect }: PersonaCardProps) {
  return (
    <label className="persona-card" style={personaStyle(persona)}>
      <input className="visually-hidden" type="radio" name="persona" checked={selected} onChange={onSelect} />
      <span className="persona-card__portrait">
        <AvatarRenderer agent={agent} persona={persona} mood={selected ? 'listening' : 'idle'} />
      </span>
      <span className="persona-card__body">
        <span className="persona-card__name">
          {persona.name}
          {selected && (
            <span className="persona-card__picked">
              <Icon name="check" size={14} />
              Selected
            </span>
          )}
        </span>
        <span className="persona-card__tagline">{persona.tagline}</span>
        <span className="persona-card__about">{persona.description}</span>
      </span>
    </label>
  );
}

export function HomePage() {
  useTitle();
  const navigate = useNavigate();
  const [prefs, updatePrefs] = usePrefs();
  const status = useLoad(() => api.status(), 'status');
  const agentsLoad = useLoad(() => api.listAgents(), 'agents');
  const [checking, setChecking] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const agents: readonly AgentProfile[] = agentsLoad.state.status === 'ready' ? agentsLoad.state.data : builtInAgents();
  const selectedAgent = agents.find((a) => a.id === prefs.personaId) ?? agents[0]!;
  const persona: Persona = selectedAgent ? agentToPersona(selectedAgent) : PERSONAS[0]!;
  const onPage = useRef(true);
  useEffect(() => {
    onPage.current = true;
    return () => {
      onPage.current = false;
    };
  }, []);
  const media = useMedia({
    mic: checking,
    camera: checking && prefs.cameraOn,
    micDeviceId: prefs.micDeviceId,
    cameraDeviceId: prefs.cameraDeviceId,
  });

  const start = async (): Promise<void> => {
    setStarting(true);
    setStartError(null);
    try {
      const conversation = await api.createConversation(persona.id);
      // Someone who has moved on to another page meanwhile is not pulled into a call.
      if (onPage.current) navigate(paths.live(conversation.id));
    } catch (error) {
      setStartError(error instanceof ApiError ? error.code : 'server_error');
      setStarting(false);
    }
  };

  return (
    <>
      <section className="hero">
        <p className="eyebrow">A face-to-face conversation with AI</p>
        <h1 className="display">
          Say it out loud. <em>Someone’s listening.</em>
        </h1>
        <p className="lede">
          Tandem is a video call with an AI persona. Talk the way you talk: pause, backtrack, change your mind halfway through a sentence, cut in. They
          keep up.
        </p>
      </section>

      <div className="home-grid">
        <section aria-labelledby="choose-title">
          <div className="home-section-head">
            <h2 id="choose-title" className="section-title">
              Who would you like to talk to?
            </h2>
            <Link className="link-inline" to={paths.agents}>
              + Create custom agent
            </Link>
          </div>
          <div className="home-mode-row">
            <span className="home-mode-label">Interface mode:</span>
            <InterfaceSwitcher mode={prefs.interfaceMode} onChange={(interfaceMode) => updatePrefs({ interfaceMode })} compact />
          </div>
          <div className="persona-grid" role="radiogroup" aria-labelledby="choose-title">
            {agents.map((candidate) => (
              <PersonaCard
                key={candidate.id}
                agent={candidate}
                persona={agentToPersona(candidate)}
                selected={candidate.id === persona.id}
                onSelect={() => updatePrefs({ personaId: candidate.id })}
              />
            ))}
          </div>
        </section>

        <GreenRoom
          persona={persona}
          prefs={prefs}
          updatePrefs={updatePrefs}
          media={media}
          checking={checking}
          onToggleCheck={() => setChecking((value) => !value)}
          brain={status.state.status === 'ready' ? status.state.data.brain : null}
          brainError={status.state.status === 'error' ? status.state.code : null}
          onRetryBrain={status.reload}
          starting={starting}
          startError={startError}
          onStart={() => void start()}
        />
      </div>
    </>
  );
}
