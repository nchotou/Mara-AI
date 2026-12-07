import { parseSse } from '../../shared/sse.ts';
import type {
  AccountProfile,
  AgentLook,
  AgentProfile,
  AgentVoice,
  ApiResponse,
  AuditChainVerification,
  AuthSessionOverview,
  AutonomyTier,
  AvatarAsset,
  AvatarMode,
  AvatarSidecarStatus,
  BillingOverview,
  BillingSubscription,
  ChannelBinding,
  ChannelInboundResult,
  ChannelPlatform,
  Conversation,
  ConversationDetail,
  CreatedChannelBinding,
  DepartmentPackSummary,
  InterruptedTurn,
  KillSwitchStatus,
  MemoryEntry,
  MemoryKind,
  OrchestrationRun,
  PackConfig,
  PersonaId,
  PlanTier,
  ServerStatus,
  SkillEntry,
  SystemHealthReport,
  ToolDefinitionSummary,
  ToolExecutionRecord,
  ToolExecutionStatus,
  TurnEvent,
  TurnRequest,
  VerticalPackId,
  VoiceEngineProvider,
  VoiceEngineStatus,
  VoiceProfile,
  WorkspaceMember,
  WorkspaceRole,
} from '../../shared/types.ts';

/** A failed request. `code` is the server's error code, or `network` / `aborted`. */
export class ApiError extends Error {
  override name = 'ApiError';
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface ConversationChange {
  title?: string;
  shared?: boolean;
}

export interface TurnStreamOptions {
  signal?: AbortSignal;
  onEvent: (event: TurnEvent) => void;
}

export interface AgentCreateInput {
  name: string;
  role: string;
  tagline: string;
  description: string;
  greeting: string;
  manner: string;
  avatarMode?: AvatarMode;
  avatarPhotoUrl?: string | null;
  maxAutonomyTier?: AutonomyTier;
  look: AgentLook;
  voice: AgentVoice;
}

export type AgentPatch = Partial<AgentCreateInput>;

export interface MemoryCreateInput {
  agentId?: string | null;
  kind?: MemoryKind;
  content: string;
  importance?: number;
  sourceConversationId?: string | null;
}

export type MemoryPatch = Partial<Omit<MemoryCreateInput, 'sourceConversationId'>>;

export interface SkillCreateInput {
  agentId?: string | null;
  name: string;
  triggerPhrase: string;
  instructions: string;
  requiredTier?: AutonomyTier;
  enabled?: boolean;
}

export type SkillPatch = Partial<SkillCreateInput>;

export interface Api {
  status(): Promise<ServerStatus>;
  /** Round-trip time to the server in milliseconds. */
  ping(): Promise<number>;
  listAgents(): Promise<AgentProfile[]>;
  createAgent(input: AgentCreateInput): Promise<AgentProfile>;
  updateAgent(id: string, patch: AgentPatch): Promise<AgentProfile>;
  deleteAgent(id: string): Promise<void>;
  listMemories(filter?: { agentId?: string; query?: string }): Promise<MemoryEntry[]>;
  createMemory(input: MemoryCreateInput): Promise<MemoryEntry>;
  updateMemory(id: string, patch: MemoryPatch): Promise<MemoryEntry>;
  deleteMemory(id: string): Promise<void>;
  listSkills(agentId?: string): Promise<SkillEntry[]>;
  createSkill(input: SkillCreateInput): Promise<SkillEntry>;
  updateSkill(id: string, patch: SkillPatch): Promise<SkillEntry>;
  deleteSkill(id: string): Promise<void>;
  listTools(): Promise<{ tools: ToolDefinitionSummary[]; killSwitch: KillSwitchStatus }>;
  executeTool(input: {
    toolName: string;
    args?: Record<string, unknown>;
    agentId?: string;
    conversationId?: string | null;
    channel?: string;
  }): Promise<ToolExecutionRecord>;
  listToolExecutions(status?: ToolExecutionStatus): Promise<ToolExecutionRecord[]>;
  verifyAuditChain(): Promise<AuditChainVerification>;
  approveToolExecution(id: string, confirmCode?: string): Promise<ToolExecutionRecord>;
  denyToolExecution(id: string): Promise<ToolExecutionRecord>;
  setKillSwitch(active: boolean, reason?: string): Promise<KillSwitchStatus>;
  avatarStatus(): Promise<AvatarSidecarStatus>;
  listAvatars(): Promise<AvatarAsset[]>;
  createAvatar(input: {
    agentId?: string | null;
    name: string;
    mode: AvatarMode;
    photos: string[];
    palette: AgentLook;
    styleSeed?: number;
    consentAttested: true;
  }): Promise<AvatarAsset>;
  deleteAvatar(id: string): Promise<void>;
  voiceStatus(): Promise<VoiceEngineStatus>;
  listVoiceProfiles(): Promise<VoiceProfile[]>;
  createVoiceProfile(input: {
    agentId?: string | null;
    name: string;
    provider?: VoiceEngineProvider;
    voiceName: string;
    referenceAudioDataUrl?: string | null;
    cloningConsent?: boolean;
    pitch?: number;
    rate?: number;
    domainVocabulary?: string[];
  }): Promise<VoiceProfile>;
  deleteVoiceProfile(id: string): Promise<void>;
  listChannels(): Promise<ChannelBinding[]>;
  createChannel(input: {
    platform: ChannelPlatform;
    label: string;
    externalHandle: string;
    agentId: string;
    allowRemoteTools?: boolean;
    enabled?: boolean;
  }): Promise<CreatedChannelBinding>;
  updateChannel(id: string, patch: { label?: string; agentId?: string; allowRemoteTools?: boolean; enabled?: boolean }): Promise<ChannelBinding>;
  deleteChannel(id: string): Promise<void>;
  simulateChannelInbound(
    id: string,
    input: { text: string; senderHandle?: string; mode?: 'message' | 'voice_call' },
  ): Promise<ChannelInboundResult>;
  listPacks(): Promise<DepartmentPackSummary[]>;
  installPack(packId: VerticalPackId): Promise<DepartmentPackSummary>;
  updatePackConfig(packId: VerticalPackId, config: PackConfig): Promise<DepartmentPackSummary>;
  uninstallPack(packId: VerticalPackId): Promise<void>;
  listOrchestrationRuns(): Promise<OrchestrationRun[]>;
  runOrchestration(input: {
    packId?: VerticalPackId | null;
    goal: string;
    agentIds?: string[];
    tradingOrderCheck?: { orderUsd?: number; currentDrawdownPct?: number; liveOrder?: boolean };
  }): Promise<OrchestrationRun>;
  promoteRunToSkill(runId: string, input: { name: string; triggerPhrase: string }): Promise<SkillEntry>;
  getAuthMe(): Promise<AuthSessionOverview>;
  registerAccount(input: { email: string; displayName: string; password: string }): Promise<AccountProfile>;
  loginAccount(input: { email: string; password: string }): Promise<AccountProfile>;
  inviteMember(input: { email: string; role: WorkspaceRole }): Promise<WorkspaceMember>;
  updateMemberRole(id: string, role: WorkspaceRole): Promise<WorkspaceMember>;
  removeMember(id: string): Promise<void>;
  getBillingOverview(): Promise<BillingOverview>;
  checkoutPlan(planTier: PlanTier): Promise<{ mode: 'stripe' | 'local'; checkoutUrl: string | null; subscription: BillingSubscription }>;
  getSystemHealth(): Promise<SystemHealthReport>;
  listConversations(): Promise<Conversation[]>;
  createConversation(personaId: PersonaId): Promise<ConversationDetail>;
  getConversation(id: string): Promise<ConversationDetail>;
  updateConversation(id: string, change: ConversationChange): Promise<ConversationDetail>;
  deleteConversation(id: string): Promise<void>;
  /** `interrupted` says how much of a reply in progress was heard, so the transcript can be trimmed to it. */
  endConversation(id: string, interrupted?: InterruptedTurn): Promise<ConversationDetail>;
  /** Resolves once the reply stream has closed; events arrive through `onEvent`. */
  streamTurn(id: string, body: TurnRequest, options: TurnStreamOptions): Promise<void>;
}

const TURN_EVENT_TYPES: ReadonlySet<string> = new Set(['user', 'delta', 'tool_event', 'done', 'error']);

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function toTurnEvent(payload: string): TurnEvent | null {
  try {
    const parsed: unknown = JSON.parse(payload);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const type = (parsed as { type?: unknown }).type;
    return typeof type === 'string' && TURN_EVENT_TYPES.has(type) ? (parsed as TurnEvent) : null;
  } catch {
    return null;
  }
}

async function errorFrom(response: Response): Promise<ApiError> {
  try {
    const body = (await response.json()) as ApiResponse<unknown>;
    if (body && body.success === false && typeof body.error === 'string') return new ApiError(body.error, response.status);
  } catch {
    // Not our envelope (a proxy error page, say); fall through to the generic code.
  }
  return new ApiError('server_error', response.status);
}

/** `signal` tells a deliberate abort apart from a connection that dropped. */
async function readTurnEvents(response: Response, onEvent: (event: TurnEvent) => void, signal?: AbortSignal): Promise<void> {
  const reader = response.body?.getReader();
  if (!reader) throw new ApiError('network', response.status);
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    // Only the read is guarded: an error thrown by `onEvent` is the caller's own and passes through.
    const { done, value } = await reader.read().catch((error: unknown) => {
      throw new ApiError(isAbort(error) || signal?.aborted ? 'aborted' : 'network', 0);
    });
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const { payloads, rest } = parseSse(done ? `${buffer}\n\n` : buffer);
    buffer = rest;
    for (const payload of payloads) {
      const event = toTurnEvent(payload);
      if (event) onEvent(event);
    }
    if (done) return;
  }
}

export function createApi(fetchImpl: FetchLike = (input, init) => fetch(input, init), now: () => number = () => performance.now()): Api {
  const send = async (path: string, init: RequestInit = {}): Promise<Response> => {
    try {
      const response = await fetchImpl(`/api${path}`, { credentials: 'same-origin', ...init });
      if (!response.ok) throw await errorFrom(response);
      return response;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(isAbort(error) ? 'aborted' : 'network', 0);
    }
  };

  const json = async <T>(path: string, method: string = 'GET', body?: unknown): Promise<T> => {
    const init: RequestInit =
      body === undefined ? { method } : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
    const response = await send(path, init);
    const envelope = (await response.json()) as ApiResponse<T>;
    if (!envelope.success) throw new ApiError(envelope.error, response.status);
    return envelope.data;
  };

  return {
    status: () => json<ServerStatus>('/status'),
    async ping() {
      const startedAt = now();
      await json<{ pong: boolean }>('/ping');
      return Math.round(now() - startedAt);
    },
    listAgents: () => json<AgentProfile[]>('/agents'),
    createAgent: (input) => json<AgentProfile>('/agents', 'POST', input),
    updateAgent: (id, patch) => json<AgentProfile>(`/agents/${encodeURIComponent(id)}`, 'PATCH', patch),
    async deleteAgent(id) {
      await json<{ id: string }>(`/agents/${encodeURIComponent(id)}`, 'DELETE');
    },
    listMemories: (filter) => {
      const params = new URLSearchParams();
      if (filter?.agentId) params.set('agentId', filter.agentId);
      if (filter?.query) params.set('q', filter.query);
      const qs = params.toString();
      return json<MemoryEntry[]>(`/memories${qs ? `?${qs}` : ''}`);
    },
    createMemory: (input) => json<MemoryEntry>('/memories', 'POST', input),
    updateMemory: (id, patch) => json<MemoryEntry>(`/memories/${encodeURIComponent(id)}`, 'PATCH', patch),
    async deleteMemory(id) {
      await json<{ id: string }>(`/memories/${encodeURIComponent(id)}`, 'DELETE');
    },
    listSkills: (agentId) => {
      const qs = agentId ? `?agentId=${encodeURIComponent(agentId)}` : '';
      return json<SkillEntry[]>(`/skills${qs}`);
    },
    createSkill: (input) => json<SkillEntry>('/skills', 'POST', input),
    updateSkill: (id, patch) => json<SkillEntry>(`/skills/${encodeURIComponent(id)}`, 'PATCH', patch),
    async deleteSkill(id) {
      await json<{ id: string }>(`/skills/${encodeURIComponent(id)}`, 'DELETE');
    },
    listTools: () => json<{ tools: ToolDefinitionSummary[]; killSwitch: KillSwitchStatus }>('/tools'),
    executeTool: (input) => json<ToolExecutionRecord>('/tools/execute', 'POST', input),
    listToolExecutions: (status) => {
      const qs = status ? `?status=${encodeURIComponent(status)}` : '';
      return json<ToolExecutionRecord[]>(`/tools/executions${qs}`);
    },
    verifyAuditChain: () => json<AuditChainVerification>('/tools/audit/verify'),
    approveToolExecution: (id, confirmCode) =>
      json<ToolExecutionRecord>(`/tools/executions/${encodeURIComponent(id)}/approve`, 'POST', confirmCode ? { confirmCode } : {}),
    denyToolExecution: (id) => json<ToolExecutionRecord>(`/tools/executions/${encodeURIComponent(id)}/deny`, 'POST'),
    setKillSwitch: (active, reason) =>
      json<KillSwitchStatus>('/tools/kill-switch', 'POST', reason ? { active, reason } : { active }),
    avatarStatus: () => json<AvatarSidecarStatus>('/avatars/status'),
    listAvatars: () => json<AvatarAsset[]>('/avatars'),
    createAvatar: (input) => json<AvatarAsset>('/avatars', 'POST', input),
    async deleteAvatar(id) {
      await json<{ id: string }>(`/avatars/${encodeURIComponent(id)}`, 'DELETE');
    },
    voiceStatus: () => json<VoiceEngineStatus>('/voice/status'),
    listVoiceProfiles: () => json<VoiceProfile[]>('/voice/profiles'),
    createVoiceProfile: (input) => json<VoiceProfile>('/voice/profiles', 'POST', input),
    async deleteVoiceProfile(id) {
      await json<{ id: string }>(`/voice/profiles/${encodeURIComponent(id)}`, 'DELETE');
    },
    listChannels: () => json<ChannelBinding[]>('/channels'),
    createChannel: (input) => json<CreatedChannelBinding>('/channels', 'POST', input),
    updateChannel: (id, patch) => json<ChannelBinding>(`/channels/${encodeURIComponent(id)}`, 'PATCH', patch),
    async deleteChannel(id) {
      await json<{ id: string }>(`/channels/${encodeURIComponent(id)}`, 'DELETE');
    },
    simulateChannelInbound: (id, input) => json<ChannelInboundResult>(`/channels/${encodeURIComponent(id)}/simulate`, 'POST', input),
    listPacks: () => json<DepartmentPackSummary[]>('/packs'),
    installPack: (packId) => json<DepartmentPackSummary>(`/packs/${encodeURIComponent(packId)}/install`, 'POST'),
    updatePackConfig: (packId, config) => json<DepartmentPackSummary>(`/packs/${encodeURIComponent(packId)}/config`, 'PATCH', config),
    async uninstallPack(packId) {
      await json<{ id: string }>(`/packs/${encodeURIComponent(packId)}`, 'DELETE');
    },
    listOrchestrationRuns: () => json<OrchestrationRun[]>('/packs/runs'),
    runOrchestration: (input) => json<OrchestrationRun>('/packs/runs', 'POST', input),
    promoteRunToSkill: (runId, input) => json<SkillEntry>(`/packs/runs/${encodeURIComponent(runId)}/promote-skill`, 'POST', input),
    getAuthMe: () => json<AuthSessionOverview>('/auth/me'),
    registerAccount: (input) => json<AccountProfile>('/auth/register', 'POST', input),
    loginAccount: (input) => json<AccountProfile>('/auth/login', 'POST', input),
    inviteMember: (input) => json<WorkspaceMember>('/auth/members', 'POST', input),
    updateMemberRole: (id, role) => json<WorkspaceMember>(`/auth/members/${encodeURIComponent(id)}`, 'PATCH', { role }),
    async removeMember(id) {
      await json<{ id: string }>(`/auth/members/${encodeURIComponent(id)}`, 'DELETE');
    },
    getBillingOverview: () => json<BillingOverview>('/billing'),
    checkoutPlan: (planTier) =>
      json<{ mode: 'stripe' | 'local'; checkoutUrl: string | null; subscription: BillingSubscription }>(
        '/billing/checkout',
        'POST',
        { planTier },
      ),
    getSystemHealth: () => json<SystemHealthReport>('/billing/health'),
    listConversations: () => json<Conversation[]>('/conversations'),
    createConversation: (personaId) => json<ConversationDetail>('/conversations', 'POST', { personaId }),
    getConversation: (id) => json<ConversationDetail>(`/conversations/${encodeURIComponent(id)}`),
    updateConversation: (id, change) => json<ConversationDetail>(`/conversations/${encodeURIComponent(id)}`, 'PATCH', change),
    async deleteConversation(id) {
      await json<{ id: string }>(`/conversations/${encodeURIComponent(id)}`, 'DELETE');
    },
    endConversation: (id, interrupted) =>
      json<ConversationDetail>(`/conversations/${encodeURIComponent(id)}/end`, 'POST', interrupted ? { interrupted } : undefined),
    async streamTurn(id, body, { signal, onEvent }) {
      const response = await send(`/conversations/${encodeURIComponent(id)}/turns`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
      await readTurnEvents(response, onEvent, signal);
    },
  };
}
