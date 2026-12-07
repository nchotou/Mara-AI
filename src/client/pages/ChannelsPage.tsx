import { useState } from 'react';
import type { FormEvent } from 'react';
import type {
  AgentProfile,
  ChannelBinding,
  ChannelInboundResult,
  ChannelPlatform,
  CreatedChannelBinding,
  VoiceEngineProvider,
  VoiceEngineStatus,
  VoiceProfile,
} from '../../shared/types.ts';
import { ErrorNote, LoadingNote } from '../components/bits.tsx';
import { Icon } from '../components/Icon.tsx';
import { useLoad } from '../hooks/useLoad.ts';
import { useTitle } from '../hooks/useTitle.ts';
import { ApiError } from '../lib/api.ts';
import { api } from '../lib/client.ts';

interface ChannelsData {
  agents: AgentProfile[];
  channels: ChannelBinding[];
  voiceStatus: VoiceEngineStatus;
  voiceProfiles: VoiceProfile[];
}

const PLATFORMS: ReadonlyArray<{ id: ChannelPlatform; label: string; placeholder: string }> = [
  { id: 'whatsapp', label: 'WhatsApp', placeholder: '+1 555 010 2020' },
  { id: 'telegram', label: 'Telegram', placeholder: '@my_bot_handle' },
  { id: 'slack', label: 'Slack', placeholder: '#ops-assistant' },
  { id: 'discord', label: 'Discord', placeholder: 'Guild / #channel' },
  { id: 'sms', label: 'SMS Text', placeholder: '+1 555 019 9988' },
  { id: 'email', label: 'Email Bridge', placeholder: 'assistant@mydomain.com' },
  { id: 'phone_sip', label: 'Phone Call (Twilio / SIP)', placeholder: '+1 555 014 7788' },
  { id: 'webrtc_call', label: 'Live WebRTC Call Link', placeholder: 'room:default' },
];

async function loadChannelsData(): Promise<ChannelsData> {
  const [agents, channels, voiceStatus, voiceProfiles] = await Promise.all([
    api.listAgents(),
    api.listChannels(),
    api.voiceStatus(),
    api.listVoiceProfiles(),
  ]);
  return { agents, channels, voiceStatus, voiceProfiles };
}

export function ChannelsPage() {
  useTitle('Channels & Voice');
  const { state, reload, setData } = useLoad(loadChannelsData, 'channels-voice');
  const [tab, setTab] = useState<'channels' | 'voice'>('channels');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Channel form
  const [platform, setPlatform] = useState<ChannelPlatform>('whatsapp');
  const [label, setLabel] = useState('My Personal WhatsApp');
  const [externalHandle, setExternalHandle] = useState('+1 555 010 2020');
  const [agentId, setAgentId] = useState('mara');
  const [allowRemoteTools, setAllowRemoteTools] = useState(true);
  const [latestCreated, setLatestCreated] = useState<CreatedChannelBinding | null>(null);

  // Simulator state
  const [simChannelId, setSimChannelId] = useState('');
  const [simMode, setSimMode] = useState<'message' | 'voice_call'>('voice_call');
  const [simText, setSimText] = useState('Read https://example.com and summarize it for me');
  const [simResult, setSimResult] = useState<ChannelInboundResult | null>(null);

  // Voice profile form
  const [vpName, setVpName] = useState('Executive Studio Voice');
  const [vpProvider, setVpProvider] = useState<VoiceEngineProvider>('browser');
  const [vpVoiceName, setVpVoiceName] = useState('Aria');
  const [vpVocab, setVpVocab] = useState('ICH-GCP, eCRF, HIPAA, SPY, QQQ');

  if (state.status === 'loading') return <LoadingNote label="Loading messaging channels and voice engines…" />;
  if (state.status === 'error') return <ErrorNote code={state.code} onRetry={reload} />;

  const { agents, channels, voiceStatus, voiceProfiles } = state.data;
  const activeSimId = simChannelId || channels[0]?.id || '';

  const connectChannel = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!label.trim() || !externalHandle.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api.createChannel({
        platform,
        label: label.trim(),
        externalHandle: externalHandle.trim(),
        agentId,
        allowRemoteTools,
        enabled: true,
      });
      setLatestCreated(created);
      setSimChannelId(created.id);
      const { webhookSecret: _secret, ...binding } = created;
      setData({ ...state.data, channels: [binding, ...channels] });
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'server_error');
    } finally {
      setBusy(false);
    }
  };

  const toggleChannelFlag = async (binding: ChannelBinding, key: 'enabled' | 'allowRemoteTools'): Promise<void> => {
    const updated = await api.updateChannel(binding.id, { [key]: !binding[key] });
    setData({ ...state.data, channels: channels.map((c) => (c.id === updated.id ? updated : c)) });
  };

  const removeChannel = async (id: string): Promise<void> => {
    await api.deleteChannel(id);
    setData({ ...state.data, channels: channels.filter((c) => c.id !== id) });
  };

  const runSimulation = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!activeSimId || !simText.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.simulateChannelInbound(activeSimId, {
        text: simText.trim(),
        senderHandle: 'owner-phone',
        mode: simMode,
      });
      setSimResult(result);
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'server_error');
    } finally {
      setBusy(false);
    }
  };

  const saveVoiceProfile = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!vpName.trim() || !vpVoiceName.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const vocab = vpVocab
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const created = await api.createVoiceProfile({
        name: vpName.trim(),
        provider: vpProvider,
        voiceName: vpVoiceName.trim(),
        domainVocabulary: vocab,
      });
      setData({ ...state.data, voiceProfiles: [created, ...voiceProfiles] });
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'server_error');
    } finally {
      setBusy(false);
    }
  };

  const deleteVoiceProfile = async (id: string): Promise<void> => {
    await api.deleteVoiceProfile(id);
    setData({ ...state.data, voiceProfiles: voiceProfiles.filter((v) => v.id !== id) });
  };

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <h1 className="display display--medium">Channels & Voice Gateway</h1>
          <p className="lede">Connect messaging apps and phone lines so your agents can take calls and safely run tasks for you.</p>
        </div>
        <div className="mode-switcher" role="tablist" aria-label="Channel and Voice tabs">
          <button type="button" role="tab" aria-selected={tab === 'channels'} className={`mode-switcher__btn ${tab === 'channels' ? 'is-active' : ''}`} onClick={() => setTab('channels')}>
            Channels & Calling ({channels.length})
          </button>
          <button type="button" role="tab" aria-selected={tab === 'voice'} className={`mode-switcher__btn ${tab === 'voice' ? 'is-active' : ''}`} onClick={() => setTab('voice')}>
            Voice Studio ({voiceProfiles.length})
          </button>
        </div>
      </header>

      {error && <ErrorNote code={error} />}

      {tab === 'channels' && (
        <div className="studio-grid">
          <section className="studio-card" aria-label="Connect messaging or phone channel">
            <h2>Connect Messaging / Calling App</h2>
            <form className="studio-form" onSubmit={(e) => void connectChannel(e)}>
              <label>
                Platform
                <select
                  value={platform}
                  onChange={(e) => {
                    const next = e.target.value as ChannelPlatform;
                    setPlatform(next);
                    const spec = PLATFORMS.find((p) => p.id === next);
                    if (spec) setExternalHandle(spec.placeholder);
                  }}
                >
                  {PLATFORMS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Connection Label
                <input type="text" required maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} />
              </label>
              <label>
                Phone Number / Bot Handle / Room
                <input type="text" required maxLength={120} value={externalHandle} onChange={(e) => setExternalHandle(e.target.value)} />
              </label>
              <label>
                Assign Default Agent
                <select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.role})
                    </option>
                  ))}
                </select>
              </label>
              <label className="studio-check">
                <input type="checkbox" checked={allowRemoteTools} onChange={(e) => setAllowRemoteTools(e.target.checked)} />
                <span>Allow safe computer & browser actions (Tier 2/3 still require out-of-band confirmation)</span>
              </label>
              <button type="submit" className="button button--primary" disabled={busy}>
                Connect Channel
              </button>
            </form>

            {latestCreated && (
              <div className="cc-safety-box" style={{ marginTop: '1rem' }}>
                <strong>Webhook Connected (Save Secret Once)</strong>
                <p>Path: <code>{latestCreated.webhookPath}</code></p>
                <p>Header <code>x-tandem-webhook-secret</code>: <code>{latestCreated.webhookSecret}</code></p>
                <p>Twilio Voice TwiML: <code>{latestCreated.webhookPath}/twilio-voice</code></p>
              </div>
            )}
          </section>

          <section className="studio-list-col" aria-label="Connected channels and simulator">
            <h2>Connected Channels & Live Call Simulator</h2>
            <ul className="studio-cards">
              {channels.length === 0 && <li className="cc-empty">No messaging or phone channels connected yet.</li>}
              {channels.map((ch) => (
                <li key={ch.id} className="agent-tile">
                  <div className="agent-tile__body">
                    <div className="agent-tile__title">
                      <strong>{ch.label}</strong>
                      <span className="chip">{ch.platform}</span>
                      <span className="chip">{ch.enabled ? 'Enabled' : 'Paused'}</span>
                      <span className="chip">{ch.allowRemoteTools ? 'Tools On' : 'Chat Only'}</span>
                    </div>
                    <p className="agent-tile__role">
                      Handle: {ch.externalHandle} · Agent: {agents.find((a) => a.id === ch.agentId)?.name ?? ch.agentId}
                    </p>
                    <div className="agent-tile__actions">
                      <button type="button" className="button button--quiet button--small" onClick={() => void toggleChannelFlag(ch, 'enabled')}>
                        {ch.enabled ? 'Pause' : 'Enable'}
                      </button>
                      <button type="button" className="button button--quiet button--small" onClick={() => void toggleChannelFlag(ch, 'allowRemoteTools')}>
                        {ch.allowRemoteTools ? 'Disable Tools' : 'Enable Tools'}
                      </button>
                      <button type="button" className="button button--quiet button--small" onClick={() => void removeChannel(ch.id)}>
                        <Icon name="trash" size={14} />
                        Disconnect
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            {channels.length > 0 && (
              <div className="studio-card" style={{ marginTop: '1rem' }}>
                <h2>Simulate Inbound Message or Phone Call</h2>
                <form className="studio-form" onSubmit={(e) => void runSimulation(e)}>
                  <div className="studio-row">
                    <label>
                      Channel
                      <select value={activeSimId} onChange={(e) => setSimChannelId(e.target.value)}>
                        {channels.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label} ({c.platform})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Interaction Type
                      <select value={simMode} onChange={(e) => setSimMode(e.target.value as 'message' | 'voice_call')}>
                        <option value="voice_call">Live Voice Call</option>
                        <option value="message">Chat Message</option>
                      </select>
                    </label>
                  </div>
                  <label>
                    Spoken / Typed Command (try &ldquo;/stop&rdquo; to test remote Kill Switch)
                    <input type="text" required value={simText} onChange={(e) => setSimText(e.target.value)} />
                  </label>
                  <button type="submit" className="button button--primary" disabled={busy}>
                    Send to Agent Runtime
                  </button>
                </form>

                {simResult && (
                  <div className="hud-caption" style={{ marginTop: '0.85rem' }}>
                    <span className="hud-caption__speaker">
                      {simResult.killSwitchTriggered ? 'Kill Switch Triggered' : `Agent Reply (${simResult.toolEvents.length} tool event(s))`}
                    </span>
                    <p>{simResult.replyText}</p>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'voice' && (
        <div className="studio-grid">
          <section className="studio-card">
            <h2>Voice & Full-Duplex Engines</h2>
            <div className="agent-tile__title" style={{ marginBottom: '1rem' }}>
              <span className="chip">Active: {voiceStatus.activeEngine}</span>
              <span className="chip">Voicebox: {voiceStatus.voiceboxConnected ? 'Connected' : 'Local Fallback'}</span>
              <span className="chip">PersonaPlex: {voiceStatus.personaplexConnected ? 'Full-Duplex Ready' : 'Standby'}</span>
            </div>
            <form className="studio-form" onSubmit={(e) => void saveVoiceProfile(e)}>
              <label>
                Profile Name
                <input type="text" required maxLength={60} value={vpName} onChange={(e) => setVpName(e.target.value)} />
              </label>
              <div className="studio-row">
                <label>
                  Engine Provider
                  <select value={vpProvider} onChange={(e) => setVpProvider(e.target.value as VoiceEngineProvider)}>
                    <option value="browser">Browser Speech (Zero Setup)</option>
                    <option value="voicebox_sidecar">Voicebox HTTP Sidecar (Cloning)</option>
                    <option value="personaplex_sidecar">PersonaPlex Sidecar (Full-Duplex)</option>
                    <option value="openai_tts">OpenAI TTS</option>
                  </select>
                </label>
                <label>
                  Voice Name / ID
                  <input type="text" required maxLength={80} value={vpVoiceName} onChange={(e) => setVpVoiceName(e.target.value)} />
                </label>
              </div>
              <label>
                Domain ASR Jargon Vocabulary (comma-separated)
                <input type="text" value={vpVocab} onChange={(e) => setVpVocab(e.target.value)} placeholder="ICH-GCP, HIPAA, SPY, QQQ" />
              </label>
              <button type="submit" className="button button--primary" disabled={busy}>
                Save Voice Profile
              </button>
            </form>
          </section>

          <section className="studio-list-col">
            <h2>Configured Voice Profiles</h2>
            <ul className="studio-cards">
              {voiceProfiles.length === 0 && <li className="cc-empty">No custom voice profiles created yet.</li>}
              {voiceProfiles.map((vp) => (
                <li key={vp.id} className="agent-tile">
                  <div className="agent-tile__body">
                    <div className="agent-tile__title">
                      <strong>{vp.name}</strong>
                      <span className="chip">{vp.provider}</span>
                      <span className="chip">{vp.voiceName}</span>
                    </div>
                    <p className="agent-tile__role">
                      Domain Vocabulary: {vp.domainVocabulary.length > 0 ? vp.domainVocabulary.join(', ') : 'None'}
                    </p>
                    <div className="agent-tile__actions">
                      <button type="button" className="button button--quiet button--small" onClick={() => void deleteVoiceProfile(vp.id)}>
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
