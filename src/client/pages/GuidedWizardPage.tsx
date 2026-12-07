import { useState } from 'react';
import { useNavigate } from 'react-router';
import { builtInAgents } from '../../shared/personas.ts';
import type { AgentProfile, InterfaceMode } from '../../shared/types.ts';
import { ErrorNote, LoadingNote } from '../components/bits.tsx';
import { Icon } from '../components/Icon.tsx';
import { InterfaceSwitcher } from '../components/InterfaceSwitcher.tsx';
import { useLoad } from '../hooks/useLoad.ts';
import { usePrefs } from '../hooks/usePrefs.ts';
import { useTitle } from '../hooks/useTitle.ts';
import { ApiError } from '../lib/api.ts';
import { api } from '../lib/client.ts';
import { paths } from '../lib/routes.ts';

interface GoalTemplate {
  id: string;
  title: string;
  subtitle: string;
  role: string;
  manner: string;
  greeting: string;
}

const GOAL_TEMPLATES: readonly GoalTemplate[] = [
  {
    id: 'daily',
    title: 'Everyday Personal Assistant',
    subtitle: 'Organize tasks, draft messages, and talk through ideas hands-free.',
    role: 'Personal Operator',
    manner: 'Warm, structured, and easy to follow. Speak in plain English and confirm before taking external actions.',
    greeting: 'Hey! I am here to help you stay on top of your day. What is first on your list?',
  },
  {
    id: 'marketing',
    title: 'Marketing & Social Video Studio',
    subtitle: 'Plan hooks, scripts, and daily content campaigns across platforms.',
    role: 'Creative Growth Director',
    manner: 'Energetic, audience-focused, and practical. Turn rough ideas into crisp short-form scripts and content plans.',
    greeting: 'Ready to create! What topic or offer should we turn into content today?',
  },
  {
    id: 'research',
    title: 'Research & Operations Analyst',
    subtitle: 'Synthesize papers, competitive intel, and structured briefs.',
    role: 'Principal Research Analyst',
    manner: 'Methodical, citation-conscious, and concise. Separate verified facts from assumptions clearly.',
    greeting: 'Hello. Tell me what question or market we are investigating today.',
  },
];

export function GuidedWizardPage() {
  useTitle('Guided Setup');
  const navigate = useNavigate();
  const [prefs, updatePrefs] = usePrefs();
  const { state, reload } = useLoad(() => api.listAgents(), 'wizard-agents');
  const [selectedGoal, setSelectedGoal] = useState<string>(GOAL_TEMPLATES[0]!.id);
  const [selectedMode, setSelectedMode] = useState<InterfaceMode>(prefs.interfaceMode);
  const [selectedAgentId, setSelectedAgentId] = useState<string>(prefs.personaId);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (state.status === 'loading') return <LoadingNote label="Preparing guided setup…" />;
  if (state.status === 'error') return <ErrorNote code={state.code} onRetry={reload} />;

  const agents = state.data.length > 0 ? state.data : builtInAgents();
  const goal = GOAL_TEMPLATES.find((g) => g.id === selectedGoal) ?? GOAL_TEMPLATES[0]!;

  const launchWithExisting = async (): Promise<void> => {
    setLaunching(true);
    setError(null);
    try {
      const targetId = agents.some((a) => a.id === selectedAgentId) ? selectedAgentId : agents[0]!.id;
      updatePrefs({ personaId: targetId, interfaceMode: selectedMode });
      const conv = await api.createConversation(targetId);
      navigate(paths.live(conv.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'server_error');
      setLaunching(false);
    }
  };

  const quickCreateFromGoal = async (): Promise<void> => {
    setLaunching(true);
    setError(null);
    try {
      const created: AgentProfile = await api.createAgent({
        name: goal.title.split(' ')[0] + ' Assistant',
        role: goal.role,
        tagline: goal.subtitle,
        description: goal.subtitle,
        greeting: goal.greeting,
        manner: goal.manner,
        avatarMode: 'svg',
        maxAutonomyTier: 1,
        look: builtInAgents()[0]!.look,
        voice: builtInAgents()[0]!.voice,
      });
      updatePrefs({ personaId: created.id, interfaceMode: selectedMode });
      const conv = await api.createConversation(created.id);
      navigate(paths.live(conv.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'server_error');
      setLaunching(false);
    }
  };

  return (
    <div className="page--narrow wizard-page">
      <p className="eyebrow">No coding needed</p>
      <h1 className="display display--medium">Guided Setup</h1>
      <p className="lede">Pick what you want help with, choose how the screen looks, and start talking in seconds.</p>

      {error && <ErrorNote code={error} />}

      <section className="wizard-step">
        <h2>1. What do you want to work on?</h2>
        <div className="wizard-cards">
          {GOAL_TEMPLATES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`wizard-option ${item.id === selectedGoal ? 'is-selected' : ''}`}
              onClick={() => setSelectedGoal(item.id)}
            >
              <strong>{item.title}</strong>
              <span>{item.subtitle}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="wizard-step">
        <h2>2. Choose your interface style</h2>
        <p className="wizard-hint">You can switch between all 4 modes at any time during a live session.</p>
        <InterfaceSwitcher mode={selectedMode} onChange={setSelectedMode} />
      </section>

      <section className="wizard-step">
        <h2>3. Pick an existing agent or create one from “{goal.title}”</h2>
        <label className="wizard-select">
          Existing Agent
          <select value={selectedAgentId} onChange={(e) => setSelectedAgentId(e.target.value)}>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} — {a.role}
              </option>
            ))}
          </select>
        </label>

        <div className="wizard-actions">
          <button type="button" className="button button--primary button--large" disabled={launching} onClick={() => void quickCreateFromGoal()}>
            Create “{goal.role}” & Start
            <Icon name="arrow" size={18} />
          </button>
          <button type="button" className="button button--quiet button--large" disabled={launching} onClick={() => void launchWithExisting()}>
            Start with Selected Agent
          </button>
        </div>
      </section>
    </div>
  );
}
