import { useState } from 'react';
import type { FormEvent } from 'react';
import type { DepartmentPackSummary, OrchestrationRun, VerticalPackId } from '../../shared/types.ts';
import { ErrorNote, LoadingNote } from '../components/bits.tsx';
import { useLoad } from '../hooks/useLoad.ts';
import { useTitle } from '../hooks/useTitle.ts';
import { ApiError } from '../lib/api.ts';
import { api } from '../lib/client.ts';

interface PacksData {
  packs: DepartmentPackSummary[];
  runs: OrchestrationRun[];
}

const SAMPLE_GOALS: Readonly<Record<VerticalPackId, string>> = {
  'marketing-video': 'Create a 45-second launch video script and Tuesday posting plan for our AI assistant.',
  'research-analyst': 'Analyze current trends in real-time voice AI and summarize top 3 opportunities with citations.',
  'trading-ops': 'Evaluate a $2,000 paper-trading swing setup on SPY with strict 2% daily drawdown protection.',
  'cro-ops': 'Draft an ICH-GCP Phase II eligibility checklist for patient screening (DOB: 1982-04-12, MRN-994812).',
};

async function loadPacksData(): Promise<PacksData> {
  const [packs, runs] = await Promise.all([api.listPacks(), api.listOrchestrationRuns()]);
  return { packs, runs };
}

export function PacksPage() {
  useTitle('Autonomous Departments');
  const { state, reload, setData } = useLoad(loadPacksData, 'packs-page');
  const [selectedPackId, setSelectedPackId] = useState<VerticalPackId>('marketing-video');
  const [goal, setGoal] = useState(SAMPLE_GOALS['marketing-video']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (state.status === 'loading') return <LoadingNote label="Loading autonomous department packs…" />;
  if (state.status === 'error') return <ErrorNote code={state.code} onRetry={reload} />;

  const { packs, runs } = state.data;

  const installPack = async (packId: VerticalPackId): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.installPack(packId);
      setData({ ...state.data, packs: packs.map((p) => (p.id === updated.id ? updated : p)) });
      setSelectedPackId(packId);
      setGoal(SAMPLE_GOALS[packId]);
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'server_error');
    } finally {
      setBusy(false);
    }
  };

  const uninstallPack = async (packId: VerticalPackId): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await api.uninstallPack(packId);
      const refreshed = await api.listPacks();
      setData({ ...state.data, packs: refreshed });
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'server_error');
    } finally {
      setBusy(false);
    }
  };

  const toggleTradingPaperOnly = async (pack: DepartmentPackSummary): Promise<void> => {
    const updated = await api.updatePackConfig(pack.id, { paperOnly: !(pack.config.paperOnly ?? true) });
    setData({ ...state.data, packs: packs.map((p) => (p.id === updated.id ? updated : p)) });
  };

  const launchMission = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!goal.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const run = await api.runOrchestration({
        packId: selectedPackId,
        goal: goal.trim(),
        ...(selectedPackId === 'trading-ops' ? { tradingOrderCheck: { orderUsd: 2000, currentDrawdownPct: 0.4, liveOrder: false } } : {}),
      });
      setData({ ...state.data, runs: [run, ...runs] });
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'server_error');
    } finally {
      setBusy(false);
    }
  };

  const promoteSkill = async (run: OrchestrationRun): Promise<void> => {
    const created = await api.promoteRunToSkill(run.id, {
      name: `${run.packId ?? 'Custom'} Playbook`,
      triggerPhrase: run.goal.split(/\s+/).slice(0, 3).join(' ').toLowerCase(),
    });
    setData({
      ...state.data,
      runs: runs.map((r) => (r.id === run.id ? { ...r, promotedSkillId: created.id } : r)),
    });
  };

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <h1 className="display display--medium">Autonomous Departments</h1>
          <p className="lede">Install turnkey specialist teams with built-in risk limits, PHI redaction, and human sign-off gates.</p>
        </div>
      </header>

      {error && <ErrorNote code={error} />}

      <section className="wizard-cards" aria-label="Vertical department packs">
        {packs.map((pack) => (
          <article key={pack.id} className="studio-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            <div className="agent-tile__title">
              <span className="chip">{pack.category}</span>
              <span className="chip">{pack.pricingTier}</span>
              {pack.installed && <span className="chip">Installed</span>}
            </div>
            <h2 style={{ margin: 0 }}>{pack.name}</h2>
            <p className="agent-tile__role">{pack.tagline}</p>
            <p className="agent-tile__desc">{pack.description}</p>
            <ul style={{ margin: 0, paddingLeft: '1.1rem', fontSize: '0.82rem', color: 'var(--ink-soft)' }}>
              {pack.guardrails.map((g) => (
                <li key={g}>{g}</li>
              ))}
            </ul>
            <p className="agent-tile__role">Specialists: {pack.specialistRoles.join(' → ')}</p>
            <div className="agent-tile__actions" style={{ marginTop: 'auto' }}>
              {!pack.installed ? (
                <button type="button" className="button button--primary button--small" disabled={busy} onClick={() => void installPack(pack.id)}>
                  Install Department
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="button button--primary button--small"
                    onClick={() => {
                      setSelectedPackId(pack.id);
                      setGoal(SAMPLE_GOALS[pack.id]);
                    }}
                  >
                    Run Mission
                  </button>
                  {pack.id === 'trading-ops' && (
                    <button type="button" className="button button--quiet button--small" onClick={() => void toggleTradingPaperOnly(pack)}>
                      {pack.config.paperOnly ?? true ? 'Paper Only: ON' : 'Paper Only: OFF'}
                    </button>
                  )}
                  <button type="button" className="button button--quiet button--small" disabled={busy} onClick={() => void uninstallPack(pack.id)}>
                    Uninstall
                  </button>
                </>
              )}
            </div>
          </article>
        ))}
      </section>

      <div className="studio-grid">
        <section className="studio-card" aria-label="Multi-agent mission runner">
          <h2>Multi-Agent Mission Orchestrator</h2>
          <form className="studio-form" onSubmit={(e) => void launchMission(e)}>
            <label>
              Department Pack
              <select
                value={selectedPackId}
                onChange={(e) => {
                  const id = e.target.value as VerticalPackId;
                  setSelectedPackId(id);
                  setGoal(SAMPLE_GOALS[id]);
                }}
              >
                {packs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.installed ? '(Installed)' : '(Default Team)'}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Mission Goal
              <textarea rows={4} required maxLength={2000} value={goal} onChange={(e) => setGoal(e.target.value)} />
            </label>
            <button type="submit" className="button button--primary" disabled={busy || !goal.trim()}>
              Execute Specialist Team
            </button>
          </form>
        </section>

        <section className="studio-list-col" aria-label="Orchestration run history">
          <h2>Mission Runs & Handoffs</h2>
          <ul className="studio-cards">
            {runs.length === 0 && <li className="cc-empty">Run a department mission to inspect agent handoffs and compliance checks.</li>}
            {runs.map((run) => (
              <li key={run.id} className="agent-tile">
                <div className="agent-tile__body">
                  <div className="agent-tile__title">
                    <span className="chip">{run.status}</span>
                    {run.packId && <span className="chip">{run.packId}</span>}
                    {run.phiRedactionCount > 0 && <span className="chip">PHI Redacted: {run.phiRedactionCount}</span>}
                    {run.requiresHumanSignOff && <span className="chip">Human Sign-Off Required</span>}
                  </div>
                  <strong>{run.goal}</strong>
                  {run.riskCheckNote && <p className="agent-tile__role">Risk / Policy: {run.riskCheckNote}</p>}
                  {run.steps.map((step, idx) => (
                    <div key={`${run.id}-${idx}`} className="hud-caption" style={{ padding: '0.6rem 0.75rem' }}>
                      <span className="hud-caption__speaker">
                        Step {idx + 1}: {step.agentName} ({step.role})
                      </span>
                      <p>{step.output}</p>
                    </div>
                  ))}
                  {run.status === 'completed' && (
                    <div className="agent-tile__actions">
                      {run.promotedSkillId ? (
                        <span className="chip">Promoted to Skill Library</span>
                      ) : (
                        <button type="button" className="button button--quiet button--small" onClick={() => void promoteSkill(run)}>
                          Promote to Reusable Skill
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
