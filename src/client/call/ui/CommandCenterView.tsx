import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router';
import type { Persona } from '../../../shared/personas.ts';
import type { AgentProfile, AuditChainVerification, BrainStatus, MemoryEntry, SkillEntry, ToolExecutionRecord } from '../../../shared/types.ts';
import type { MouthShape } from '../../../shared/visemes.ts';
import type { AvatarMood } from '../../components/AvatarFace.tsx';
import { AvatarRenderer } from '../../components/AvatarRenderer.tsx';
import { BrainChip } from '../../components/bits.tsx';
import { Icon } from '../../components/Icon.tsx';
import { TranscriptList } from '../../components/TranscriptList.tsx';
import { api } from '../../lib/client.ts';
import { formatDuration } from '../../lib/format.ts';
import { paths } from '../../lib/routes.ts';
import type { CallState } from '../state.ts';
import { isReplying, remainingMs } from '../state.ts';
import { Composer } from './TranscriptPanel.tsx';

interface CommandCenterViewProps {
  agent: AgentProfile;
  agents: readonly AgentProfile[];
  persona: Persona;
  brain: BrainStatus;
  state: CallState;
  mood: AvatarMood;
  getMouth: () => MouthShape;
  phaseLabel: string;
  switcher: React.ReactNode;
  killSwitch: React.ReactNode;
  approvals: React.ReactNode;
  executions: readonly ToolExecutionRecord[];
  onExecutionCreated: (execution: ToolExecutionRecord) => void;
  onToggleMic: () => void;
  onInterrupt: () => void;
  onSend: (text: string) => void;
  onEnd: () => void;
}

export function CommandCenterView(props: CommandCenterViewProps) {
  const {
    agent,
    agents,
    persona,
    brain,
    state,
    mood,
    getMouth,
    phaseLabel,
    switcher,
    killSwitch,
    approvals,
    executions,
    onExecutionCreated,
    onToggleMic,
    onInterrupt,
    onSend,
    onEnd,
  } = props;
  const [memories, setMemories] = useState<MemoryEntry[]>([]);
  const [skills, setSkills] = useState<SkillEntry[]>([]);
  const [memoryDraft, setMemoryDraft] = useState('');
  const [auditCheck, setAuditCheck] = useState<AuditChainVerification | null>(null);
  const [busy, setBusy] = useState(false);

  const refreshSidePanels = async (): Promise<void> => {
    try {
      const [memList, skillList] = await Promise.all([api.listMemories({ agentId: agent.id }), api.listSkills(agent.id)]);
      setMemories(memList);
      setSkills(skillList);
    } catch {
      // Side panels stay resilient during offline states.
    }
  };

  useEffect(() => {
    void refreshSidePanels();
  }, [agent.id]);

  const addMemory = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const content = memoryDraft.trim();
    if (!content || busy) return;
    setBusy(true);
    try {
      const created = await api.createMemory({ agentId: agent.id, kind: 'fact', content, importance: 4 });
      setMemories((prev) => [created, ...prev]);
      setMemoryDraft('');
    } finally {
      setBusy(false);
    }
  };

  const toggleSkill = async (skill: SkillEntry): Promise<void> => {
    const updated = await api.updateSkill(skill.id, { enabled: !skill.enabled });
    setSkills((prev) => prev.map((item) => (item.id === skill.id ? updated : item)));
  };

  const runQuickTool = async (toolName: string, args: Record<string, unknown>): Promise<void> => {
    const rec = await api.executeTool({ toolName, args, agentId: agent.id, channel: 'command_center' });
    onExecutionCreated(rec);
  };

  const checkAuditChain = async (): Promise<void> => {
    setAuditCheck(await api.verifyAuditChain());
  };

  return (
    <div className="cc-shell">
      <header className="cc-topbar">
        <div className="cc-topbar__left">
          <span className="cc-title">Command Center</span>
          <span className={`phase phase--${state.phase}`}>
            <span className="phase__dot" aria-hidden="true" />
            {phaseLabel}
          </span>
          <span className="hud-clock">{formatDuration(remainingMs(state))}</span>
        </div>
        {switcher}
        <div className="cc-topbar__actions">
          {killSwitch}
          <button type="button" className="button button--quiet button--small" onClick={onToggleMic}>
            <Icon name={state.micMuted ? 'micOff' : 'mic'} size={16} />
            {state.micMuted ? 'Muted' : 'Listening'}
          </button>
          <button type="button" className="button button--quiet button--small" disabled={!isReplying(state)} onClick={onInterrupt}>
            <Icon name="stop" size={16} />
            Stop
          </button>
          <button type="button" className="button button--danger button--small" onClick={onEnd}>
            <Icon name="hangUp" size={16} />
            End
          </button>
        </div>
      </header>
      {approvals}

      <div className="cc-grid">
        <aside className="cc-pane" aria-label="Agent roster">
          <div className="cc-pane__head">
            <h2>Agent Roster</h2>
            <Link className="link-inline" to={paths.agents}>
              Manage
            </Link>
          </div>
          <ul className="cc-list">
            {agents.map((item) => (
              <li key={item.id} className={`cc-roster-item ${item.id === agent.id ? 'is-active' : ''}`}>
                <div>
                  <strong>{item.name}</strong>
                  <p>{item.role}</p>
                </div>
                <span className="chip">Tier {item.maxAutonomyTier}</span>
              </li>
            ))}
          </ul>
          <div className="cc-safety-box">
            <strong>Safety Policy Guard</strong>
            <p>4-Tier Permission Engine active. Tier 0/1 local reads & drafts allowed; Tier 2/3 external/financial actions require confirmation.</p>
          </div>
        </aside>

        <main className="cc-main">
          <div className="cc-agent-banner">
            <div className={`cc-avatar portrait--${state.phase}`}>
              <AvatarRenderer agent={agent} persona={persona} mood={mood} getMouth={getMouth} label={agent.name} />
            </div>
            <div>
              <h1>{agent.name}</h1>
              <p>{agent.tagline}</p>
              <BrainChip brain={brain} />
            </div>
          </div>

          <div className="cc-transcript" tabIndex={0} role="region" aria-label="Live conversation">
            <TranscriptList lines={state.transcript} personaName={agent.name} />
          </div>

          <Composer personaName={agent.name} disabled={state.phase === 'ended'} focusRequests={0} onSend={onSend} />
        </main>

        <aside className="cc-pane" aria-label="Memory and skills">
          <div className="cc-pane__head">
            <h2>Persistent Memory</h2>
            <span className="chip">{memories.length}</span>
          </div>
          <form className="cc-mini-form" onSubmit={(e) => void addMemory(e)}>
            <input
              type="text"
              placeholder="Save a fact or preference…"
              value={memoryDraft}
              onChange={(e) => setMemoryDraft(e.target.value)}
            />
            <button type="submit" className="button button--primary button--small" disabled={busy || !memoryDraft.trim()}>
              Save
            </button>
          </form>
          <ul className="cc-list cc-list--compact">
            {memories.length === 0 && <li className="cc-empty">No saved memories yet.</li>}
            {memories.slice(0, 8).map((mem) => (
              <li key={mem.id} className="cc-memory-item">
                <span className="chip">{mem.kind}</span>
                <span>{mem.content}</span>
              </li>
            ))}
          </ul>

          <div className="cc-pane__head cc-pane__head--spaced">
            <h2>Active Skills</h2>
            <Link className="link-inline" to={paths.agents}>
              Edit
            </Link>
          </div>
          <ul className="cc-list cc-list--compact">
            {skills.length === 0 && <li className="cc-empty">No skills added yet.</li>}
            {skills.map((skill) => (
              <li key={skill.id} className="cc-skill-item">
                <div>
                  <strong>{skill.name}</strong>
                  <p>Trigger: “{skill.triggerPhrase}”</p>
                </div>
                <button type="button" className="button button--quiet button--small" onClick={() => void toggleSkill(skill)}>
                  {skill.enabled ? 'On' : 'Off'}
                </button>
              </li>
            ))}
          </ul>

          <div className="cc-pane__head cc-pane__head--spaced">
            <h2>Actions & Audit Log</h2>
            <button type="button" className="link-inline" style={{ background: 'none', border: 0, cursor: 'pointer' }} onClick={() => void checkAuditChain()}>
              Verify Chain
            </button>
          </div>
          <div className="cc-quick-tools">
            <button type="button" className="button button--quiet button--small" onClick={() => void runQuickTool('workspace_list_files', {})}>
              List Workspace
            </button>
            <button
              type="button"
              className="button button--quiet button--small"
              onClick={() => void runQuickTool('browser_submit_action', { url: 'https://example.com', actionLabel: 'Publish Post', payloadSummary: 'Sample Tier 2 approval check' })}
            >
              Test Tier 2 Approval
            </button>
          </div>
          {auditCheck && (
            <p className="cc-audit-badge">
              {auditCheck.valid ? `Audit Chain Valid (${auditCheck.checked} entries)` : `Broken at ${auditCheck.brokenAtId}`}
            </p>
          )}
          <ul className="cc-list cc-list--compact">
            {executions.length === 0 && <li className="cc-empty">No actions recorded yet.</li>}
            {executions.slice(0, 5).map((exec) => (
              <li key={exec.id} className="cc-memory-item">
                <span className="chip">{exec.status}</span>
                <span>{exec.summary}</span>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
