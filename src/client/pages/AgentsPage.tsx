import { useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { agentToPersona, builtInAgents } from '../../shared/personas.ts';
import type {
  AgentLook,
  AgentProfile,
  AutonomyTier,
  AvatarAsset,
  AvatarMode,
  AvatarSidecarStatus,
  MemoryEntry,
  MemoryKind,
  SkillEntry,
} from '../../shared/types.ts';
import { LIMITS } from '../../shared/types.ts';
import { AvatarRenderer } from '../components/AvatarRenderer.tsx';
import { ErrorNote, LoadingNote } from '../components/bits.tsx';
import { Icon } from '../components/Icon.tsx';
import { personaStyle } from '../components/personaStyle.ts';
import { useLoad } from '../hooks/useLoad.ts';
import { usePrefs } from '../hooks/usePrefs.ts';
import { useTitle } from '../hooks/useTitle.ts';
import { ApiError } from '../lib/api.ts';
import { api } from '../lib/client.ts';
import { compressPortraitFile } from '../lib/photoTools.ts';
import { paths } from '../lib/routes.ts';

interface StudioData {
  agents: AgentProfile[];
  memories: MemoryEntry[];
  skills: SkillEntry[];
  avatars: AvatarAsset[];
  avatarSidecar: AvatarSidecarStatus;
}

const LOOK_PRESETS: ReadonlyArray<{ label: string; look: AgentLook }> = [
  {
    label: 'Warm Coral',
    look: { skin: '#e7b79a', skinShade: '#cf9578', hair: '#3a2420', hairStyle: 'bob', top: '#b9482f', accent: '#ff9b7a', backdrop: ['#3b2a2a', '#17120f'] },
  },
  {
    label: 'Deep Teal',
    look: { skin: '#a8754f', skinShade: '#86573a', hair: '#16130f', hairStyle: 'crop', top: '#1f5c58', accent: '#6fd3c1', backdrop: ['#1d3331', '#0e1413'] },
  },
  {
    label: 'Amber Studio',
    look: { skin: '#d8a47f', skinShade: '#b8825e', hair: '#2a1d17', hairStyle: 'crop', top: '#8c5319', accent: '#f1c26b', backdrop: ['#332717', '#14100b'] },
  },
  {
    label: 'Slate Indigo',
    look: { skin: '#f0cbb5', skinShade: '#d5a88e', hair: '#1d1f2b', hairStyle: 'bob', top: '#3c4d7a', accent: '#8db4ff', backdrop: ['#21273b', '#101218'] },
  },
];

async function loadStudio(): Promise<StudioData> {
  const [agents, memories, skills, avatars, avatarSidecar] = await Promise.all([
    api.listAgents(),
    api.listMemories(),
    api.listSkills(),
    api.listAvatars(),
    api.avatarStatus(),
  ]);
  return { agents, memories, skills, avatars, avatarSidecar };
}

export function AgentsPage() {
  useTitle('Agents & Avatar Studio');
  const navigate = useNavigate();
  const [, updatePrefs] = usePrefs();
  const { state, reload, setData } = useLoad(loadStudio, 'agents-studio');
  const [tab, setTab] = useState<'agents' | 'avatars' | 'memories' | 'skills'>('agents');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Agent form state
  const [name, setName] = useState('');
  const [role, setRole] = useState('Executive Assistant');
  const [tagline, setTagline] = useState('Focused, reliable, and proactive');
  const [greeting, setGreeting] = useState('Hi! Ready whenever you are. What should we tackle first?');
  const [manner, setManner] = useState('Clear, calm, and practical. Ask short clarifying questions before taking big actions.');
  const [tier, setTier] = useState<AutonomyTier>(1);
  const [presetIdx, setPresetIdx] = useState(0);

  // Memory form state
  const [memAgentId, setMemAgentId] = useState<string>('');
  const [memKind, setMemKind] = useState<MemoryKind>('preference');
  const [memContent, setMemContent] = useState('');
  const [memImportance, setMemImportance] = useState(4);

  // Skill form state
  const [skillAgentId, setSkillAgentId] = useState<string>('');
  const [skillName, setSkillName] = useState('');
  const [skillTrigger, setSkillTrigger] = useState('');
  const [skillInstructions, setSkillInstructions] = useState('');
  const [skillTier, setSkillTier] = useState<AutonomyTier>(1);

  // Photo-to-Avatar Studio state
  const [avName, setAvName] = useState('My Digital Twin');
  const [avMode, setAvMode] = useState<AvatarMode>('photorealistic_twin');
  const [avPhotos, setAvPhotos] = useState<string[]>([]);
  const [avPalette, setAvPalette] = useState<AgentLook>(LOOK_PRESETS[0]!.look);
  const [avAgentId, setAvAgentId] = useState<string>('');
  const [avCreateNewAgent, setAvCreateNewAgent] = useState(true);
  const [avConsent, setAvConsent] = useState(false);
  const [avTestSpeech, setAvTestSpeech] = useState(true);

  if (state.status === 'loading') return <LoadingNote label="Loading agents, avatars, memories, and skills…" />;
  if (state.status === 'error') return <ErrorNote code={state.code} onRetry={reload} />;

  const { agents, memories, skills, avatars, avatarSidecar } = state.data;
  const presetLook = LOOK_PRESETS[presetIdx]?.look ?? LOOK_PRESETS[0]!.look;
  const previewPersona = agentToPersona({
    ...(builtInAgents()[0]!),
    id: 'preview',
    name: name.trim() || 'New Agent',
    look: presetLook,
  });

  const createAgent = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api.createAgent({
        name: name.trim(),
        role: role.trim() || 'Assistant',
        tagline: tagline.trim() || 'Custom AI agent',
        description: `${role.trim() || 'Assistant'} · Autonomy Tier ${tier}`,
        greeting: greeting.trim(),
        manner: manner.trim(),
        avatarMode: 'svg',
        maxAutonomyTier: tier,
        look: presetLook,
        voice: { preferred: ['Aria', 'Jenny', 'Guy', 'Daniel'], pitch: 1, rate: 1 },
      });
      setData({ ...state.data, agents: [agents[0]!, agents[1]!, created, ...agents.slice(2)] });
      setName('');
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'server_error');
    } finally {
      setBusy(false);
    }
  };

  const deleteAgent = async (id: string): Promise<void> => {
    setError(null);
    try {
      await api.deleteAgent(id);
      setData({ ...state.data, agents: agents.filter((a) => a.id !== id) });
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'server_error');
    }
  };

  const startCallWith = async (id: string): Promise<void> => {
    setError(null);
    try {
      updatePrefs({ personaId: id });
      const conv = await api.createConversation(id);
      navigate(paths.live(conv.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'server_error');
    }
  };

  const createMemory = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!memContent.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api.createMemory({
        agentId: memAgentId || null,
        kind: memKind,
        content: memContent.trim(),
        importance: memImportance,
      });
      setData({ ...state.data, memories: [created, ...memories] });
      setMemContent('');
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'server_error');
    } finally {
      setBusy(false);
    }
  };

  const deleteMemory = async (id: string): Promise<void> => {
    await api.deleteMemory(id);
    setData({ ...state.data, memories: memories.filter((m) => m.id !== id) });
  };

  const createSkill = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!skillName.trim() || !skillTrigger.trim() || !skillInstructions.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api.createSkill({
        agentId: skillAgentId || null,
        name: skillName.trim(),
        triggerPhrase: skillTrigger.trim(),
        instructions: skillInstructions.trim(),
        requiredTier: skillTier,
        enabled: true,
      });
      setData({ ...state.data, skills: [created, ...skills] });
      setSkillName('');
      setSkillTrigger('');
      setSkillInstructions('');
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'server_error');
    } finally {
      setBusy(false);
    }
  };

  const toggleSkill = async (skill: SkillEntry): Promise<void> => {
    const updated = await api.updateSkill(skill.id, { enabled: !skill.enabled });
    setData({ ...state.data, skills: skills.map((s) => (s.id === skill.id ? updated : s)) });
  };

  const deleteSkill = async (id: string): Promise<void> => {
    await api.deleteSkill(id);
    setData({ ...state.data, skills: skills.filter((s) => s.id !== id) });
  };

  const handlePhotosSelected = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const files = Array.from(event.target.files ?? []).slice(0, 5);
    if (files.length === 0) return;
    setError(null);
    setBusy(true);
    try {
      const processed = await Promise.all(files.map((file) => compressPortraitFile(file)));
      setAvPhotos(processed.map((item) => item.dataUrl));
      if (processed[0]) setAvPalette(processed[0].palette);
    } catch {
      setError('invalid_request');
    } finally {
      setBusy(false);
    }
  };

  const createAvatarFromPhotos = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!avName.trim() || avPhotos.length === 0 || !avConsent || busy) return;
    setBusy(true);
    setError(null);
    try {
      let targetAgentId = avAgentId || null;
      let nextAgents = agents;
      if (avCreateNewAgent) {
        const createdAgent = await api.createAgent({
          name: avName.trim(),
          role: 'Personal AI Twin',
          tagline: avMode === 'photorealistic_twin' ? 'Photorealistic avatar twin' : 'Stylized 3D avatar',
          description: `Auto-generated from ${avPhotos.length} portrait photo(s).`,
          greeting: `Hey! It's ${avName.trim()}. What should we work on today?`,
          manner: 'Natural, attentive, and helpful.',
          avatarMode: avMode,
          avatarPhotoUrl: avPhotos[0] ?? null,
          maxAutonomyTier: 1,
          look: avPalette,
          voice: { preferred: ['Aria', 'Jenny', 'Guy', 'Daniel'], pitch: 1, rate: 1 },
        });
        targetAgentId = createdAgent.id;
        nextAgents = [agents[0]!, agents[1]!, createdAgent, ...agents.slice(2)];
      } else if (targetAgentId) {
        const updatedAgent = await api.updateAgent(targetAgentId, {
          avatarMode: avMode,
          avatarPhotoUrl: avPhotos[0] ?? null,
          look: avPalette,
        });
        nextAgents = agents.map((a) => (a.id === updatedAgent.id ? updatedAgent : a));
      }

      const createdAvatar = await api.createAvatar({
        agentId: targetAgentId,
        name: avName.trim(),
        mode: avMode,
        photos: avPhotos,
        palette: avPalette,
        consentAttested: true,
      });
      setData({ ...state.data, agents: nextAgents, avatars: [createdAvatar, ...avatars] });
      setAvPhotos([]);
      setAvConsent(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'server_error');
    } finally {
      setBusy(false);
    }
  };

  const deleteAvatar = async (id: string): Promise<void> => {
    await api.deleteAvatar(id);
    setData({ ...state.data, avatars: avatars.filter((a) => a.id !== id) });
  };

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <h1 className="display display--medium">Agents, Avatars & Memory</h1>
          <p className="lede">Build custom AI agents, photo-to-avatar digital twins, persistent memories, and reusable skills.</p>
        </div>
        <div className="mode-switcher" role="tablist" aria-label="Studio sections">
          <button type="button" role="tab" aria-selected={tab === 'agents'} className={`mode-switcher__btn ${tab === 'agents' ? 'is-active' : ''}`} onClick={() => setTab('agents')}>
            Agents ({agents.length})
          </button>
          <button type="button" role="tab" aria-selected={tab === 'avatars'} className={`mode-switcher__btn ${tab === 'avatars' ? 'is-active' : ''}`} onClick={() => setTab('avatars')}>
            Avatar Studio ({avatars.length})
          </button>
          <button type="button" role="tab" aria-selected={tab === 'memories'} className={`mode-switcher__btn ${tab === 'memories' ? 'is-active' : ''}`} onClick={() => setTab('memories')}>
            Memories ({memories.length})
          </button>
          <button type="button" role="tab" aria-selected={tab === 'skills'} className={`mode-switcher__btn ${tab === 'skills' ? 'is-active' : ''}`} onClick={() => setTab('skills')}>
            Skills ({skills.length})
          </button>
        </div>
      </header>

      {error && <ErrorNote code={error} />}

      {tab === 'agents' && (
        <div className="studio-grid">
          <section className="studio-card" aria-label="Create custom agent">
            <h2>Create Custom Agent</h2>
            <div className="studio-preview" style={personaStyle(previewPersona)}>
              <div className="studio-preview__face">
                <AvatarRenderer persona={previewPersona} mood="listening" />
              </div>
              <div>
                <strong>{name.trim() || 'New Agent'}</strong>
                <p>{role}</p>
              </div>
            </div>
            <form className="studio-form" onSubmit={(e) => void createAgent(e)}>
              <label>
                Agent Name
                <input type="text" required maxLength={LIMITS.agentNameMax} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g., Maya Growth Lead" />
              </label>
              <label>
                Role
                <input type="text" required maxLength={LIMITS.agentRoleMax} value={role} onChange={(e) => setRole(e.target.value)} />
              </label>
              <label>
                Tagline
                <input type="text" required maxLength={120} value={tagline} onChange={(e) => setTagline(e.target.value)} />
              </label>
              <label>
                Opening Greeting
                <input type="text" required maxLength={400} value={greeting} onChange={(e) => setGreeting(e.target.value)} />
              </label>
              <label>
                Personality & Instructions
                <textarea rows={3} required maxLength={1000} value={manner} onChange={(e) => setManner(e.target.value)} />
              </label>
              <div className="studio-row">
                <label>
                  Look Preset
                  <select value={presetIdx} onChange={(e) => setPresetIdx(Number(e.target.value))}>
                    {LOOK_PRESETS.map((p, idx) => (
                      <option key={p.label} value={idx}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Max Autonomy Tier
                  <select value={tier} onChange={(e) => setTier(Number(e.target.value) as AutonomyTier)}>
                    <option value={0}>Tier 0 · Read-Only</option>
                    <option value={1}>Tier 1 · Local Drafts</option>
                    <option value={2}>Tier 2 · External (Confirm)</option>
                    <option value={3}>Tier 3 · Critical (2FA)</option>
                  </select>
                </label>
              </div>
              <button type="submit" className="button button--primary" disabled={busy || !name.trim()}>
                Create Agent
              </button>
            </form>
          </section>

          <section className="studio-list-col" aria-label="Available agents">
            <h2>Your Agent Workforce</h2>
            <ul className="studio-cards">
              {agents.map((agent) => {
                const persona = agentToPersona(agent);
                return (
                  <li key={agent.id} className="agent-tile" style={personaStyle(persona)}>
                    <div className="agent-tile__avatar">
                      <AvatarRenderer agent={agent} persona={persona} />
                    </div>
                    <div className="agent-tile__body">
                      <div className="agent-tile__title">
                        <strong>{agent.name}</strong>
                        <span className="chip">{agent.builtIn ? 'Built-in' : 'Custom'}</span>
                        <span className="chip">Tier {agent.maxAutonomyTier}</span>
                      </div>
                      <p className="agent-tile__role">{agent.role} — {agent.tagline}</p>
                      <p className="agent-tile__desc">{agent.manner}</p>
                      <div className="agent-tile__actions">
                        <button type="button" className="button button--primary button--small" onClick={() => void startCallWith(agent.id)}>
                          Talk Now
                          <Icon name="arrow" size={14} />
                        </button>
                        {!agent.builtIn && (
                          <button type="button" className="button button--quiet button--small" onClick={() => void deleteAgent(agent.id)}>
                            <Icon name="trash" size={14} />
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}

      {tab === 'avatars' && (
        <div className="studio-grid">
          <section className="studio-card" aria-label="Photo to Avatar Studio">
            <div className="cc-pane__head">
              <h2>Photo-to-Avatar Creator</h2>
              <span className="chip">{avatarSidecar.connected ? 'GPU Sidecar' : 'Local 60fps'}</span>
            </div>
            <div className="avatar-studio-preview" style={personaStyle({ ...previewPersona, look: avPalette })}>
              <div className="avatar-studio-preview__stage">
                <AvatarRenderer
                  persona={{ ...previewPersona, look: avPalette }}
                  mode={avMode}
                  photoUrl={avPhotos[0] ?? null}
                  mood={avTestSpeech ? 'speaking' : 'idle'}
                  getMouth={
                    avTestSpeech
                      ? () => {
                          const t = performance.now() / 160;
                          return { open: 0.15 + Math.abs(Math.sin(t)) * 0.65, wide: 0.4 + Math.cos(t * 0.7) * 0.35 };
                        }
                      : undefined
                  }
                />
              </div>
              <button type="button" className="button button--quiet button--small" onClick={() => setAvTestSpeech((v) => !v)}>
                {avTestSpeech ? 'Pause Motion Test' : 'Test Speech Motion'}
              </button>
            </div>

            <form className="studio-form" onSubmit={(e) => void createAvatarFromPhotos(e)}>
              <label>
                Avatar Name
                <input type="text" required maxLength={60} value={avName} onChange={(e) => setAvName(e.target.value)} />
              </label>
              <label>
                Avatar Style Mode
                <select value={avMode} onChange={(e) => setAvMode(e.target.value as AvatarMode)}>
                  <option value="photorealistic_twin">Photorealistic Twin (Photo-Driven)</option>
                  <option value="stylized_3d">Auto-Generated Stylized 3D Avatar</option>
                </select>
              </label>
              <label>
                Upload 1–5 Portrait Photos
                <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(e) => void handlePhotosSelected(e)} />
              </label>
              {avPhotos.length > 0 && (
                <div className="avatar-thumbs">
                  {avPhotos.map((src, i) => (
                    <img key={i} src={src} alt={`Uploaded portrait ${i + 1}`} />
                  ))}
                </div>
              )}
              <label className="studio-check">
                <input type="checkbox" checked={avCreateNewAgent} onChange={(e) => setAvCreateNewAgent(e.target.checked)} />
                <span>Automatically create a new AI agent using this avatar</span>
              </label>
              {!avCreateNewAgent && (
                <label>
                  Attach to Existing Custom Agent
                  <select value={avAgentId} onChange={(e) => setAvAgentId(e.target.value)}>
                    <option value="">Save to Avatar Library only</option>
                    {agents
                      .filter((a) => !a.builtIn)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <label className="studio-check">
                <input type="checkbox" checked={avConsent} onChange={(e) => setAvConsent(e.target.checked)} />
                <span>I confirm these photos are of me or I have explicit permission to create an AI avatar from them.</span>
              </label>
              <button type="submit" className="button button--primary" disabled={busy || avPhotos.length === 0 || !avConsent || !avName.trim()}>
                Generate & Save Avatar
              </button>
            </form>
          </section>

          <section className="studio-list-col" aria-label="Saved Avatars">
            <h2>Your Generated Avatars</h2>
            <ul className="studio-cards">
              {avatars.length === 0 && <li className="cc-empty">Upload 1–5 portrait photos to create your first stylized 3D or photorealistic avatar.</li>}
              {avatars.map((av) => (
                <li key={av.id} className="agent-tile" style={personaStyle({ ...previewPersona, look: av.palette })}>
                  <div className="agent-tile__avatar">
                    <AvatarRenderer
                      persona={{ ...previewPersona, look: av.palette }}
                      mode={av.mode}
                      photoUrl={av.primaryPhotoDataUrl}
                      styleSeed={av.styleSeed}
                    />
                  </div>
                  <div className="agent-tile__body">
                    <div className="agent-tile__title">
                      <strong>{av.name}</strong>
                      <span className="chip">{av.mode === 'photorealistic_twin' ? 'Photorealistic Twin' : 'Stylized 3D'}</span>
                      <span className="chip">{av.photoCount} photo(s)</span>
                    </div>
                    <p className="agent-tile__role">60fps ARKit Blendshape Engine · Seed #{av.styleSeed}</p>
                    <div className="agent-tile__actions">
                      {av.agentId && (
                        <button type="button" className="button button--primary button--small" onClick={() => void startCallWith(av.agentId!)}>
                          Call Twin
                          <Icon name="arrow" size={14} />
                        </button>
                      )}
                      <button type="button" className="button button--quiet button--small" onClick={() => void deleteAvatar(av.id)}>
                        <Icon name="trash" size={14} />
                        Delete
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {tab === 'memories' && (
        <div className="studio-grid">
          <section className="studio-card">
            <h2>Add Persistent Memory</h2>
            <form className="studio-form" onSubmit={(e) => void createMemory(e)}>
              <label>
                Applies To Agent
                <select value={memAgentId} onChange={(e) => setMemAgentId(e.target.value)}>
                  <option value="">All Agents (Shared Memory)</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="studio-row">
                <label>
                  Kind
                  <select value={memKind} onChange={(e) => setMemKind(e.target.value as MemoryKind)}>
                    <option value="preference">Preference</option>
                    <option value="fact">Fact</option>
                    <option value="goal">Goal</option>
                    <option value="context">Context</option>
                  </select>
                </label>
                <label>
                  Importance (1–5)
                  <input type="number" min={1} max={5} value={memImportance} onChange={(e) => setMemImportance(Number(e.target.value))} />
                </label>
              </div>
              <label>
                Memory Content
                <textarea rows={3} required maxLength={LIMITS.memoryContentMax} value={memContent} onChange={(e) => setMemContent(e.target.value)} placeholder="e.g., I prefer concise executive summaries and publish videos on Tuesdays." />
              </label>
              <button type="submit" className="button button--primary" disabled={busy || !memContent.trim()}>
                Save Memory
              </button>
            </form>
          </section>

          <section className="studio-list-col">
            <h2>Saved Memories</h2>
            <ul className="studio-cards">
              {memories.length === 0 && <li className="cc-empty">No memories stored yet.</li>}
              {memories.map((mem) => (
                <li key={mem.id} className="agent-tile">
                  <div className="agent-tile__body">
                    <div className="agent-tile__title">
                      <span className="chip">{mem.kind}</span>
                      <span className="chip">Importance {mem.importance}</span>
                      <span className="chip">{mem.agentId ? agents.find((a) => a.id === mem.agentId)?.name ?? 'Agent' : 'Global'}</span>
                    </div>
                    <p>{mem.content}</p>
                    <div className="agent-tile__actions">
                      <button type="button" className="button button--quiet button--small" onClick={() => void deleteMemory(mem.id)}>
                        <Icon name="trash" size={14} />
                        Remove
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {tab === 'skills' && (
        <div className="studio-grid">
          <section className="studio-card">
            <h2>Teach Reusable Skill</h2>
            <form className="studio-form" onSubmit={(e) => void createSkill(e)}>
              <label>
                Applies To Agent
                <select value={skillAgentId} onChange={(e) => setSkillAgentId(e.target.value)}>
                  <option value="">All Agents</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Skill Name
                <input type="text" required maxLength={80} value={skillName} onChange={(e) => setSkillName(e.target.value)} placeholder="e.g., Daily Morning Brief" />
              </label>
              <label>
                Trigger Phrase
                <input type="text" required maxLength={120} value={skillTrigger} onChange={(e) => setSkillTrigger(e.target.value)} placeholder="e.g., morning brief" />
              </label>
              <label>
                Step-by-Step Instructions
                <textarea rows={3} required maxLength={LIMITS.skillInstructionsMax} value={skillInstructions} onChange={(e) => setSkillInstructions(e.target.value)} placeholder="Summarize top goals, calendar priorities, and ask which task to start first." />
              </label>
              <label>
                Required Permission Tier
                <select value={skillTier} onChange={(e) => setSkillTier(Number(e.target.value) as AutonomyTier)}>
                  <option value={0}>Tier 0 · Read-Only</option>
                  <option value={1}>Tier 1 · Local Drafts</option>
                  <option value={2}>Tier 2 · External (Confirm)</option>
                  <option value={3}>Tier 3 · Critical (2FA)</option>
                </select>
              </label>
              <button type="submit" className="button button--primary" disabled={busy || !skillName.trim() || !skillTrigger.trim() || !skillInstructions.trim()}>
                Save Skill
              </button>
            </form>
          </section>

          <section className="studio-list-col">
            <h2>Skill Library</h2>
            <ul className="studio-cards">
              {skills.length === 0 && <li className="cc-empty">No skills added yet.</li>}
              {skills.map((skill) => (
                <li key={skill.id} className="agent-tile">
                  <div className="agent-tile__body">
                    <div className="agent-tile__title">
                      <strong>{skill.name}</strong>
                      <span className="chip">{skill.enabled ? 'Enabled' : 'Disabled'}</span>
                      <span className="chip">Used {skill.usageCount}×</span>
                    </div>
                    <p className="agent-tile__role">Trigger: “{skill.triggerPhrase}” · Tier {skill.requiredTier}</p>
                    <p>{skill.instructions}</p>
                    <div className="agent-tile__actions">
                      <button type="button" className="button button--quiet button--small" onClick={() => void toggleSkill(skill)}>
                        {skill.enabled ? 'Disable' : 'Enable'}
                      </button>
                      <button type="button" className="button button--quiet button--small" onClick={() => void deleteSkill(skill.id)}>
                        <Icon name="trash" size={14} />
                        Delete
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
