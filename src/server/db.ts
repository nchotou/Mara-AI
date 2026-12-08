import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  persona_id TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'ended')),
  shared INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  ended_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_conversations_owner ON conversations (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  interrupted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages (conversation_id, seq);

CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  tagline TEXT NOT NULL,
  description TEXT NOT NULL,
  greeting TEXT NOT NULL,
  manner TEXT NOT NULL,
  avatar_mode TEXT NOT NULL DEFAULT 'svg' CHECK (avatar_mode IN ('svg', 'stylized_3d', 'photorealistic_twin')),
  avatar_photo_url TEXT,
  max_autonomy_tier INTEGER NOT NULL DEFAULT 1 CHECK (max_autonomy_tier BETWEEN 0 AND 3),
  look_json TEXT NOT NULL,
  voice_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_agents_owner ON agents (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  agent_id TEXT,
  kind TEXT NOT NULL DEFAULT 'fact' CHECK (kind IN ('fact', 'preference', 'goal', 'context')),
  content TEXT NOT NULL,
  importance INTEGER NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
  source_conversation_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_memories_owner ON memories (owner_id, importance DESC, updated_at DESC);

CREATE TABLE IF NOT EXISTS skills (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  agent_id TEXT,
  name TEXT NOT NULL,
  trigger_phrase TEXT NOT NULL,
  instructions TEXT NOT NULL,
  required_tier INTEGER NOT NULL DEFAULT 0 CHECK (required_tier BETWEEN 0 AND 3),
  enabled INTEGER NOT NULL DEFAULT 1,
  usage_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_skills_owner ON skills (owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS tool_executions (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL,
  conversation_id TEXT,
  agent_id TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  tier INTEGER NOT NULL CHECK (tier BETWEEN 0 AND 3),
  summary TEXT NOT NULL,
  args_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending_approval', 'approved', 'denied', 'running', 'completed', 'failed', 'aborted')),
  result_summary TEXT,
  error TEXT,
  requested_by_channel TEXT NOT NULL DEFAULT 'web',
  requires_oob INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  completed_at INTEGER,
  prev_hash TEXT NOT NULL,
  entry_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tool_executions_owner ON tool_executions (owner_id, seq DESC);

CREATE TABLE IF NOT EXISTS avatar_assets (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  agent_id TEXT,
  name TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('svg', 'stylized_3d', 'photorealistic_twin')),
  photo_count INTEGER NOT NULL,
  primary_photo_data_url TEXT,
  palette_json TEXT NOT NULL,
  style_seed INTEGER NOT NULL DEFAULT 1,
  consent_attested INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('ready', 'processing', 'failed')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_avatar_assets_owner ON avatar_assets (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS voice_profiles (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  agent_id TEXT,
  name TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('browser', 'openai_tts', 'voicebox_sidecar', 'personaplex_sidecar')),
  voice_name TEXT NOT NULL,
  reference_audio_data_url TEXT,
  cloning_consent INTEGER NOT NULL DEFAULT 0,
  pitch REAL NOT NULL DEFAULT 1,
  rate REAL NOT NULL DEFAULT 1,
  domain_vocab_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_voice_profiles_owner ON voice_profiles (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS channel_bindings (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('whatsapp', 'telegram', 'slack', 'discord', 'sms', 'email', 'phone_sip', 'webrtc_call')),
  label TEXT NOT NULL,
  external_handle TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  allow_remote_tools INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 1,
  secret_hash TEXT NOT NULL,
  last_conversation_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_channel_bindings_owner ON channel_bindings (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS installed_packs (
  owner_id TEXT NOT NULL,
  pack_id TEXT NOT NULL,
  agent_ids_json TEXT NOT NULL,
  config_json TEXT NOT NULL,
  installed_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (owner_id, pack_id)
);

CREATE TABLE IF NOT EXISTS orchestration_runs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  pack_id TEXT,
  goal TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('completed', 'blocked', 'failed')),
  steps_json TEXT NOT NULL,
  phi_redaction_count INTEGER NOT NULL DEFAULT 0,
  risk_check_note TEXT,
  requires_human_signoff INTEGER NOT NULL DEFAULT 0,
  promoted_skill_id TEXT,
  created_at INTEGER NOT NULL,
  completed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_orchestration_runs_owner ON orchestration_runs (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'admin', 'operator', 'viewer')),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS workspace_members (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'operator', 'viewer')),
  invited_at INTEGER NOT NULL,
  UNIQUE (owner_id, email)
);
CREATE INDEX IF NOT EXISTS idx_workspace_members_owner ON workspace_members (owner_id, invited_at DESC);

CREATE TABLE IF NOT EXISTS subscriptions (
  owner_id TEXT PRIMARY KEY,
  plan_tier TEXT NOT NULL DEFAULT 'free_local' CHECK (plan_tier IN ('free_local', 'pro', 'business', 'enterprise')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'past_due', 'canceled')),
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  monthly_turn_quota INTEGER NOT NULL DEFAULT 500,
  monthly_tool_quota INTEGER NOT NULL DEFAULT 250,
  monthly_orchestration_quota INTEGER NOT NULL DEFAULT 40,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS usage_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  metric TEXT NOT NULL CHECK (metric IN ('llm_turns', 'voice_seconds', 'avatar_gpu_seconds', 'tool_runs', 'orchestration_runs')),
  quantity REAL NOT NULL,
  unit_cost_usd REAL NOT NULL DEFAULT 0,
  meta_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_events_owner ON usage_events (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS stripe_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  processed_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS paper_portfolios (
  owner_id TEXT PRIMARY KEY,
  cash_usd REAL NOT NULL,
  starting_cash_usd REAL NOT NULL,
  realized_pnl_usd REAL NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS paper_positions (
  owner_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  quantity REAL NOT NULL,
  avg_price_usd REAL NOT NULL,
  mark_price_usd REAL NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (owner_id, symbol)
);

CREATE TABLE IF NOT EXISTS paper_orders (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
  quantity REAL NOT NULL,
  order_type TEXT NOT NULL CHECK (order_type IN ('market', 'limit')),
  limit_price_usd REAL,
  status TEXT NOT NULL CHECK (status IN ('filled', 'rejected')),
  fill_price_usd REAL,
  notional_usd REAL,
  realized_pnl_usd REAL NOT NULL DEFAULT 0,
  reason TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_paper_orders_owner ON paper_orders (owner_id, created_at DESC);
`;

export const IN_MEMORY = ':memory:';

/** Opens the database, creating the file, its folder, and the schema if needed. */
export function openDatabase(path: string): DatabaseSync {
  if (path !== IN_MEMORY) mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON;');
  if (path !== IN_MEMORY) db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  return db;
}
