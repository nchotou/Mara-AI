import { useState } from 'react';
import type { FormEvent } from 'react';
import type {
  AuthSessionOverview,
  BillingOverview,
  PlanTier,
  SystemHealthReport,
  WorkspaceRole,
} from '../../shared/types.ts';
import { ErrorNote, LoadingNote } from '../components/bits.tsx';
import { useLoad } from '../hooks/useLoad.ts';
import { useTitle } from '../hooks/useTitle.ts';
import { ApiError } from '../lib/api.ts';
import { api } from '../lib/client.ts';

interface WorkspacePageData {
  auth: AuthSessionOverview;
  billing: BillingOverview;
  health: SystemHealthReport;
}

async function loadWorkspaceData(): Promise<WorkspacePageData> {
  const [auth, billing, health] = await Promise.all([api.getAuthMe(), api.getBillingOverview(), api.getSystemHealth()]);
  return { auth, billing, health };
}

function MeterBar({ label, used, limit }: { label: string; used: number; limit: number }) {
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem' }}>
        <span>{label}</span>
        <strong>
          {used.toLocaleString()} / {limit.toLocaleString()} ({pct}%)
        </strong>
      </div>
      <div style={{ height: '8px', background: 'rgba(128,128,128,0.18)', borderRadius: '999px', overflow: 'hidden' }}>
        <div
          style={{
            width: `${pct}%`,
            height: '100%',
            background: pct >= 90 ? '#d9483b' : '#2f7d68',
            transition: 'width 180ms ease',
          }}
        />
      </div>
    </div>
  );
}

export function BillingPage() {
  useTitle('Workspace & Billing');
  const { state, reload, setData } = useLoad(loadWorkspaceData, 'billing-page');
  const [authMode, setAuthMode] = useState<'register' | 'login'>('register');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>('operator');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (state.status === 'loading') return <LoadingNote label="Loading workspace, billing & health…" />;
  if (state.status === 'error') return <ErrorNote code={state.code} onRetry={reload} />;

  const { auth, billing, health } = state.data;
  const sub = billing.subscription;
  const usage = billing.usage;

  const refreshAll = async (): Promise<void> => {
    const fresh = await loadWorkspaceData();
    setData(fresh);
  };

  const selectPlan = async (planTier: PlanTier): Promise<void> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.checkoutPlan(planTier);
      if (res.checkoutUrl) {
        setNotice(`Stripe Checkout URL ready: ${res.checkoutUrl}`);
      } else {
        setNotice(`Plan updated locally to ${planTier}.`);
      }
      await refreshAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'server_error');
    } finally {
      setBusy(false);
    }
  };

  const handleAuthSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!email.trim() || !password) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (authMode === 'register') {
        const account = await api.registerAccount({
          email: email.trim(),
          displayName: displayName.trim() || email.split('@')[0] || 'Owner',
          password,
        });
        setNotice(`Workspace account created for ${account.email}.`);
      } else {
        const account = await api.loginAccount({ email: email.trim(), password });
        setNotice(`Signed in as ${account.email}.`);
      }
      setPassword('');
      await refreshAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'server_error');
    } finally {
      setBusy(false);
    }
  };

  const handleInviteSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!inviteEmail.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.inviteMember({ email: inviteEmail.trim(), role: inviteRole });
      setInviteEmail('');
      await refreshAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'server_error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <h1 className="display display--medium">Workspace, Billing & Desktop</h1>
          <p className="lede">Manage subscription quotas, RBAC workspace access, Stripe billing webhooks, and Windows desktop packaging.</p>
        </div>
        <span className="chip">{sub.planTier} ({sub.status})</span>
      </header>

      {error && <ErrorNote code={error} />}
      {notice && (
        <div className="studio-card" style={{ borderColor: '#2f7d68' }}>
          <p style={{ margin: 0 }}>{notice}</p>
        </div>
      )}

      <section className="studio-grid" aria-label="Usage metering and plans">
        <article className="studio-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div className="agent-tile__title">
            <h2 className="section-title" style={{ margin: 0 }}>Monthly Usage Metering</h2>
            <span className="chip">Est. ${usage.estimatedCostUsd.toFixed(4)}</span>
          </div>
          <MeterBar label="Agent LLM turns" used={usage.totals.llm_turns} limit={sub.monthlyTurnQuota} />
          <MeterBar label="Autonomous tool runs" used={usage.totals.tool_runs} limit={sub.monthlyToolQuota} />
          <MeterBar label="Multi-agent orchestrations" used={usage.totals.orchestration_runs} limit={sub.monthlyOrchestrationQuota} />
          <p className="hint" style={{ margin: 0 }}>
            Voice seconds: {usage.totals.voice_seconds} · Avatar GPU seconds: {usage.totals.avatar_gpu_seconds}
          </p>
        </article>

        <article className="studio-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div className="agent-tile__title">
            <h2 className="section-title" style={{ margin: 0 }}>Plans & Monetization</h2>
            <span className="chip">{billing.stripeConfigured ? 'Stripe live' : 'Local dev mode'}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.6rem' }}>
            {billing.plans.map((plan) => {
              const isCurrent = plan.tier === sub.planTier;
              return (
                <div
                  key={plan.tier}
                  style={{
                    border: '1px solid var(--line)',
                    borderRadius: '10px',
                    padding: '0.7rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.35rem',
                  }}
                >
                  <strong>{plan.name}</strong>
                  <span>${plan.monthlyPriceUsd}/mo</span>
                  <span className="hint">{plan.monthlyTurnQuota.toLocaleString()} turns</span>
                  <button
                    type="button"
                    className={isCurrent ? 'button button--ghost' : 'button button--primary'}
                    disabled={busy || isCurrent}
                    onClick={() => void selectPlan(plan.tier)}
                  >
                    {isCurrent ? 'Current plan' : 'Switch plan'}
                  </button>
                </div>
              );
            })}
          </div>
        </article>
      </section>

      <section className="studio-grid" aria-label="Account and RBAC">
        <article className="studio-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <h2 className="section-title" style={{ margin: 0 }}>Workspace Account & RBAC</h2>
          {auth.account ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <p style={{ margin: 0 }}>
                Signed in as <strong>{auth.account.displayName}</strong> ({auth.account.email})
              </p>
              <p className="hint" style={{ margin: 0 }}>
                Role: {auth.account.role} · Permissions: {auth.permissions.join(', ')}
              </p>
            </div>
          ) : (
            <form onSubmit={(e) => void handleAuthSubmit(e)} className="studio-form">
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="button"
                  className={authMode === 'register' ? 'button button--primary' : 'button button--ghost'}
                  onClick={() => setAuthMode('register')}
                >
                  Create account
                </button>
                <button
                  type="button"
                  className={authMode === 'login' ? 'button button--primary' : 'button button--ghost'}
                  onClick={() => setAuthMode('login')}
                >
                  Sign in
                </button>
              </div>
              <label className="field">
                <span className="field__label">Email</span>
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="founder@company.com" />
              </label>
              {authMode === 'register' && (
                <label className="field">
                  <span className="field__label">Display name</span>
                  <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Workspace Owner" />
                </label>
              )}
              <label className="field">
                <span className="field__label">Password (min 8 chars)</span>
                <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
              </label>
              <button type="submit" className="button button--primary" disabled={busy}>
                {authMode === 'register' ? 'Upgrade cookie to account' : 'Sign in to workspace'}
              </button>
            </form>
          )}

          <hr style={{ border: 0, borderTop: '1px solid var(--line)', width: '100%' }} />
          <form onSubmit={(e) => void handleInviteSubmit(e)} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <input
              type="email"
              required
              placeholder="teammate@company.com"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
            />
            <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as WorkspaceRole)}>
              <option value="admin">admin</option>
              <option value="operator">operator</option>
              <option value="viewer">viewer</option>
            </select>
            <button type="submit" className="button button--ghost" disabled={busy}>
              Invite member
            </button>
          </form>

          {auth.members.length > 0 && (
            <ul className="plain-list" style={{ margin: 0 }}>
              {auth.members.map((member) => (
                <li key={member.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <span>{member.email}</span>
                  <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                    <select
                      aria-label={`Role for ${member.email}`}
                      value={member.role}
                      onChange={async (e) => {
                        await api.updateMemberRole(member.id, e.target.value as WorkspaceRole);
                        await refreshAll();
                      }}
                    >
                      <option value="owner">owner</option>
                      <option value="admin">admin</option>
                      <option value="operator">operator</option>
                      <option value="viewer">viewer</option>
                    </select>
                    <button
                      type="button"
                      className="button button--ghost"
                      onClick={async () => {
                        await api.removeMember(member.id);
                        await refreshAll();
                      }}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="studio-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <h2 className="section-title" style={{ margin: 0 }}>System Health & Windows Desktop</h2>
          <ul className="plain-list" style={{ margin: 0 }}>
            <li>Database: <strong>{health.dbOk ? 'Healthy (SQLite WAL)' : 'Error'}</strong> (Postgres+pgvector schema in <code>src/server/db/postgresSchema.sql</code>)</li>
            <li>Brain provider: <strong>{health.brain?.label ?? 'Unavailable'}</strong></li>
            <li>
              Tool audit chain:{' '}
              <strong>
                {health.auditChain ? (health.auditChain.valid ? `Valid (${health.auditChain.checked} records)` : 'Tampered') : 'Disabled'}
              </strong>
            </li>
            <li>Emergency kill switch: <strong>{health.killSwitch?.active ? 'ACTIVE' : 'Armed (Standby)'}</strong></li>
            <li>Avatar sidecar: <strong>{health.avatarSidecar?.connected ? 'Connected (GPU)' : 'Browser Local 60fps'}</strong></li>
            <li>Voice engine: <strong>{health.voiceEngine?.activeEngine ?? 'browser'}</strong></li>
          </ul>
          <div style={{ padding: '0.75rem', border: '1px solid var(--line)', borderRadius: '10px' }}>
            <strong>Windows Electron Desktop App (desktop/)</strong>
            <p className="hint" style={{ margin: '0.35rem 0 0' }}>
              Launch the native Windows tray & Ambient HUD overlay via <code>cd desktop; npm install; npm start</code> or build a Windows installer with <code>npm run dist:win</code>. Global hotkey <code>Ctrl+Shift+K</code> triggers the emergency kill switch.
            </p>
          </div>
        </article>
      </section>
    </div>
  );
}
