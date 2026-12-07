/** Types shared by the browser and the server. */

export type Role = 'user' | 'assistant';
export type ConversationStatus = 'live' | 'ended';
export type BuiltInPersonaId = 'mara' | 'idris';
export type PersonaId = string;

export type InterfaceMode = 'video_call' | 'ambient_hud' | 'command_center' | 'guided_wizard';
export type AutonomyTier = 0 | 1 | 2 | 3;
export type AvatarMode = 'svg' | 'stylized_3d' | 'photorealistic_twin';
export type MemoryKind = 'fact' | 'preference' | 'goal' | 'context';

export interface AgentLook {
  skin: string;
  skinShade: string;
  hair: string;
  hairStyle: 'bob' | 'crop';
  top: string;
  accent: string;
  backdrop: [string, string];
}

export interface AgentVoice {
  /** Substrings matched against installed voice names, best first. */
  preferred: string[];
  pitch: number;
  rate: number;
}

export interface AgentProfile {
  id: PersonaId;
  builtIn: boolean;
  name: string;
  role: string;
  tagline: string;
  description: string;
  greeting: string;
  manner: string;
  avatarMode: AvatarMode;
  avatarPhotoUrl: string | null;
  maxAutonomyTier: AutonomyTier;
  look: AgentLook;
  voice: AgentVoice;
  createdAt: number;
  updatedAt: number;
}

export interface MemoryEntry {
  id: string;
  agentId: string | null;
  kind: MemoryKind;
  content: string;
  importance: number;
  sourceConversationId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface SkillEntry {
  id: string;
  agentId: string | null;
  name: string;
  triggerPhrase: string;
  instructions: string;
  requiredTier: AutonomyTier;
  enabled: boolean;
  usageCount: number;
  createdAt: number;
  updatedAt: number;
}

export type ToolCategory = 'browser' | 'os' | 'workspace' | 'memory' | 'critical';
export type ToolExecutionStatus = 'pending_approval' | 'approved' | 'denied' | 'running' | 'completed' | 'failed' | 'aborted';

export interface ToolDefinitionSummary {
  name: string;
  label: string;
  description: string;
  tier: AutonomyTier;
  category: ToolCategory;
}

export interface ToolExecutionRecord {
  id: string;
  conversationId: string | null;
  agentId: string;
  toolName: string;
  tier: AutonomyTier;
  summary: string;
  argsJson: string;
  status: ToolExecutionStatus;
  resultSummary: string | null;
  error: string | null;
  requestedByChannel: string;
  requiresOutOfBandConfirm: boolean;
  createdAt: number;
  decidedAt: number | null;
  completedAt: number | null;
  prevHash: string;
  entryHash: string;
}

export interface KillSwitchStatus {
  active: boolean;
  triggeredAt: number | null;
  reason: string | null;
  abortedCount: number;
}

export interface AuditChainVerification {
  valid: boolean;
  checked: number;
  brokenAtId: string | null;
}

export interface AvatarAsset {
  id: string;
  agentId: string | null;
  name: string;
  mode: AvatarMode;
  photoCount: number;
  primaryPhotoDataUrl: string | null;
  palette: AgentLook;
  styleSeed: number;
  consentAttested: boolean;
  status: 'ready' | 'processing' | 'failed';
  createdAt: number;
  updatedAt: number;
}

export interface AvatarSidecarStatus {
  connected: boolean;
  endpoint: string | null;
  engine: 'browser_local' | 'gpu_sidecar';
  capabilities: string[];
}

export type VoiceEngineProvider = 'browser' | 'openai_tts' | 'voicebox_sidecar' | 'personaplex_sidecar';

export interface VoiceProfile {
  id: string;
  agentId: string | null;
  name: string;
  provider: VoiceEngineProvider;
  voiceName: string;
  referenceAudioDataUrl: string | null;
  cloningConsent: boolean;
  pitch: number;
  rate: number;
  domainVocabulary: string[];
  createdAt: number;
  updatedAt: number;
}

export interface VoiceEngineStatus {
  activeEngine: VoiceEngineProvider;
  voiceboxConnected: boolean;
  personaplexConnected: boolean;
  openaiTtsAvailable: boolean;
  fullDuplexReady: boolean;
}

export type ChannelPlatform =
  | 'whatsapp'
  | 'telegram'
  | 'slack'
  | 'discord'
  | 'sms'
  | 'email'
  | 'phone_sip'
  | 'webrtc_call';

export interface ChannelBinding {
  id: string;
  platform: ChannelPlatform;
  label: string;
  externalHandle: string;
  agentId: string;
  allowRemoteTools: boolean;
  enabled: boolean;
  lastConversationId: string | null;
  webhookPath: string;
  createdAt: number;
  updatedAt: number;
}

export interface CreatedChannelBinding extends ChannelBinding {
  webhookSecret: string;
}

export interface ChannelInboundResult {
  conversationId: string;
  replyText: string;
  toolEvents: ToolExecutionRecord[];
  killSwitchTriggered: boolean;
}

export type VerticalPackId = 'marketing-video' | 'research-analyst' | 'trading-ops' | 'cro-ops';

export interface PackConfig {
  paperOnly?: boolean;
  maxPositionUsd?: number;
  maxDailyDrawdownPct?: number;
  strictPhiRedaction?: boolean;
  requireBrandReview?: boolean;
}

export interface DepartmentPackSummary {
  id: VerticalPackId;
  name: string;
  category: string;
  tagline: string;
  description: string;
  pricingTier: 'starter' | 'pro' | 'business' | 'enterprise';
  guardrails: string[];
  specialistRoles: string[];
  installed: boolean;
  installedAgentIds: string[];
  config: PackConfig;
}

export interface OrchestrationStep {
  agentId: string;
  agentName: string;
  role: string;
  output: string;
  toolEvents: ToolExecutionRecord[];
  durationMs: number;
}

export interface OrchestrationRun {
  id: string;
  packId: VerticalPackId | null;
  goal: string;
  status: 'completed' | 'blocked' | 'failed';
  steps: OrchestrationStep[];
  phiRedactionCount: number;
  riskCheckNote: string | null;
  requiresHumanSignOff: boolean;
  promotedSkillId: string | null;
  createdAt: number;
  completedAt: number | null;
}

export type WorkspaceRole = 'owner' | 'admin' | 'operator' | 'viewer';
export type WorkspacePermission = 'view' | 'chat' | 'run_tools' | 'approve_tier3' | 'manage_members' | 'manage_billing';
export type PlanTier = 'free_local' | 'pro' | 'business' | 'enterprise';
export type UsageMetric = 'llm_turns' | 'voice_seconds' | 'avatar_gpu_seconds' | 'tool_runs' | 'orchestration_runs';

export interface AccountProfile {
  id: string;
  email: string;
  displayName: string;
  role: WorkspaceRole;
  createdAt: number;
}

export interface WorkspaceMember {
  id: string;
  email: string;
  role: WorkspaceRole;
  invitedAt: number;
}

export interface AuthSessionOverview {
  account: AccountProfile | null;
  members: WorkspaceMember[];
  permissions: WorkspacePermission[];
}

export interface PlanCatalogEntry {
  tier: PlanTier;
  name: string;
  monthlyPriceUsd: number;
  monthlyTurnQuota: number;
  monthlyToolQuota: number;
  monthlyOrchestrationQuota: number;
  highlights: string[];
}

export interface BillingSubscription {
  planTier: PlanTier;
  status: 'active' | 'past_due' | 'canceled';
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  monthlyTurnQuota: number;
  monthlyToolQuota: number;
  monthlyOrchestrationQuota: number;
  updatedAt: number;
}

export interface UsageSummary {
  periodStart: number;
  totals: Record<UsageMetric, number>;
  estimatedCostUsd: number;
}

export interface BillingOverview {
  subscription: BillingSubscription;
  usage: UsageSummary;
  plans: PlanCatalogEntry[];
  stripeConfigured: boolean;
}

export interface SystemHealthReport {
  dbOk: boolean;
  brain: BrainStatus | null;
  auditChain: AuditChainVerification | null;
  killSwitch: KillSwitchStatus | null;
  avatarSidecar: AvatarSidecarStatus | null;
  voiceEngine: VoiceEngineStatus | null;
  subscription: BillingSubscription;
  usage: UsageSummary;
}

export interface Message {
  id: string;
  conversationId: string;
  role: Role;
  text: string;
  createdAt: number;
  /** True when the caller cut the assistant off; `text` holds only what was heard. */
  interrupted: boolean;
}

export interface Conversation {
  id: string;
  personaId: PersonaId;
  title: string;
  status: ConversationStatus;
  shared: boolean;
  createdAt: number;
  endedAt: number | null;
  messageCount: number;
}

export interface ConversationDetail extends Conversation {
  messages: Message[];
  isOwner: boolean;
}

export type BrainProvider = 'claude' | 'chatgpt' | 'cursor' | 'antigravity' | 'omniroute' | 'local' | 'scripted';

export interface BrainStatus {
  provider: BrainProvider;
  /** Who is answering, in words for the caller: "Claude", "Cursor via OmniRoute". */
  label: string;
  model: string | null;
  /** Whether camera frames are passed to this brain. */
  sees: boolean;
  /** Where a turn's words are sent to produce the reply; null when they stay on this server. */
  destination: string | null;
  note: string;
}

export interface ServerStatus {
  brain: BrainStatus;
  sessionMinutes: number;
}

/** One model a local runtime already has on disk. */
export interface LocalModelInfo {
  /** The id to put in TANDEM_MODEL. */
  id: string;
  /** What to show a person: the id, plus size when the runtime reports one. */
  label: string;
  parameterSize: string | null;
  sizeBytes: number | null;
}

/** What a probe of the local runtimes on this machine found. */
export interface LocalModelsReport {
  /** True when something answered at the configured address. */
  reachable: boolean;
  /** Which protocol answered: Ollama's own API, or an OpenAI-style /v1/models. */
  kind: 'ollama' | 'openai_compatible' | 'none';
  /** The address that was probed. */
  endpoint: string;
  models: LocalModelInfo[];
  /** Why nothing answered, or what to do next. */
  note: string;
}

export interface CameraFrame {
  mediaType: 'image/jpeg';
  /** Base64 without a data: prefix. */
  data: string;
}

/** Sent with a turn when the caller cut the previous reply short. */
export interface InterruptedTurn {
  /** What the caller actually heard of the last reply before cutting in. */
  heardText: string;
}

export interface TurnRequest {
  text: string;
  frame?: CameraFrame;
  interrupted?: InterruptedTurn;
}

/** Server-sent events on the turn stream. */
export type TurnEvent =
  | { type: 'user'; message: Message }
  | { type: 'delta'; text: string }
  | { type: 'tool_event'; execution: ToolExecutionRecord }
  | { type: 'done'; message: Message }
  | { type: 'error'; error: string };

/** Envelope for every JSON response. */
export type ApiResponse<T> = { success: true; data: T } | { success: false; error: string };

export const LIMITS = {
  turnTextMax: 2000,
  titleMax: 80,
  /** Base64 characters; about 300 KB of JPEG. */
  frameDataMax: 400_000,
  historyTurns: 40,
  agentNameMax: 48,
  agentRoleMax: 60,
  memoryContentMax: 500,
  skillInstructionsMax: 1000,
} as const;
