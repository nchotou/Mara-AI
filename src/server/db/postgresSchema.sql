-- Tandem Commercial Tier C PostgreSQL + pgvector Migration Schema
-- Target: PostgreSQL 16+ with pgvector extension enabled.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS accounts (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'admin', 'operator', 'viewer')),
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS workspace_members (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'operator', 'viewer')),
  invited_at BIGINT NOT NULL,
  UNIQUE (owner_id, email)
);
CREATE INDEX IF NOT EXISTS idx_pg_workspace_members_owner ON workspace_members (owner_id, invited_at DESC);

CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL,
  persona_id TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'ended')),
  shared BOOLEAN NOT NULL DEFAULT FALSE,
  created_at BIGINT NOT NULL,
  ended_at BIGINT
);
CREATE INDEX IF NOT EXISTS idx_pg_conversations_owner ON conversations (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS messages (
  seq BIGSERIAL PRIMARY KEY,
  id UUID NOT NULL UNIQUE,
  conversation_id UUID NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  text TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  interrupted BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_pg_messages_conversation ON messages (conversation_id, seq);

CREATE TABLE IF NOT EXISTS agents (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  tagline TEXT NOT NULL,
  description TEXT NOT NULL,
  greeting TEXT NOT NULL,
  manner TEXT NOT NULL,
  avatar_mode TEXT NOT NULL DEFAULT 'svg' CHECK (avatar_mode IN ('svg', 'stylized_3d', 'photorealistic_twin')),
  avatar_photo_url TEXT,
  max_autonomy_tier SMALLINT NOT NULL DEFAULT 1 CHECK (max_autonomy_tier BETWEEN 0 AND 3),
  look_json JSONB NOT NULL,
  voice_json JSONB NOT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pg_agents_owner ON agents (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS memories (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL,
  agent_id TEXT,
  kind TEXT NOT NULL DEFAULT 'fact' CHECK (kind IN ('fact', 'preference', 'goal', 'context')),
  content TEXT NOT NULL,
  importance SMALLINT NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
  source_conversation_id UUID,
  embedding vector(1536),
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pg_memories_owner ON memories (owner_id, importance DESC, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_pg_memories_embedding ON memories USING hnsw (embedding vector_cosine_ops);

CREATE TABLE IF NOT EXISTS skills (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL,
  agent_id TEXT,
  name TEXT NOT NULL,
  trigger_phrase TEXT NOT NULL,
  instructions TEXT NOT NULL,
  required_tier SMALLINT NOT NULL DEFAULT 0 CHECK (required_tier BETWEEN 0 AND 3),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  usage_count INTEGER NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS tool_executions (
  seq BIGSERIAL PRIMARY KEY,
  id UUID NOT NULL UNIQUE,
  owner_id UUID NOT NULL,
  conversation_id UUID,
  agent_id TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  tier SMALLINT NOT NULL CHECK (tier BETWEEN 0 AND 3),
  summary TEXT NOT NULL,
  args_json JSONB NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending_approval', 'approved', 'denied', 'running', 'completed', 'failed', 'aborted')),
  result_summary TEXT,
  error TEXT,
  requested_by_channel TEXT NOT NULL DEFAULT 'web',
  requires_oob BOOLEAN NOT NULL DEFAULT FALSE,
  created_at BIGINT NOT NULL,
  decided_at BIGINT,
  completed_at BIGINT,
  prev_hash TEXT NOT NULL,
  entry_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pg_tool_executions_owner ON tool_executions (owner_id, seq DESC);

CREATE TABLE IF NOT EXISTS avatar_assets (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL,
  agent_id TEXT,
  name TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('svg', 'stylized_3d', 'photorealistic_twin')),
  photo_count INTEGER NOT NULL,
  primary_photo_data_url TEXT,
  palette_json JSONB NOT NULL,
  style_seed INTEGER NOT NULL DEFAULT 1,
  consent_attested BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'ready',
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS voice_profiles (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL,
  agent_id TEXT,
  name TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('browser', 'openai_tts', 'voicebox_sidecar', 'personaplex_sidecar')),
  voice_name TEXT NOT NULL,
  reference_audio_data_url TEXT,
  cloning_consent BOOLEAN NOT NULL DEFAULT FALSE,
  pitch REAL NOT NULL DEFAULT 1,
  rate REAL NOT NULL DEFAULT 1,
  domain_vocab_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS channel_bindings (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL,
  platform TEXT NOT NULL,
  label TEXT NOT NULL,
  external_handle TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  allow_remote_tools BOOLEAN NOT NULL DEFAULT TRUE,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  secret_hash TEXT NOT NULL,
  last_conversation_id UUID,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS installed_packs (
  owner_id UUID NOT NULL,
  pack_id TEXT NOT NULL,
  agent_ids_json JSONB NOT NULL,
  config_json JSONB NOT NULL,
  installed_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (owner_id, pack_id)
);

CREATE TABLE IF NOT EXISTS orchestration_runs (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL,
  pack_id TEXT,
  goal TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('completed', 'blocked', 'failed')),
  steps_json JSONB NOT NULL,
  phi_redaction_count INTEGER NOT NULL DEFAULT 0,
  risk_check_note TEXT,
  requires_human_signoff BOOLEAN NOT NULL DEFAULT FALSE,
  promoted_skill_id UUID,
  created_at BIGINT NOT NULL,
  completed_at BIGINT
);

CREATE TABLE IF NOT EXISTS subscriptions (
  owner_id UUID PRIMARY KEY,
  plan_tier TEXT NOT NULL DEFAULT 'free_local' CHECK (plan_tier IN ('free_local', 'pro', 'business', 'enterprise')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'past_due', 'canceled')),
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  monthly_turn_quota INTEGER NOT NULL DEFAULT 500,
  monthly_tool_quota INTEGER NOT NULL DEFAULT 250,
  monthly_orchestration_quota INTEGER NOT NULL DEFAULT 40,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS usage_events (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL,
  metric TEXT NOT NULL CHECK (metric IN ('llm_turns', 'voice_seconds', 'avatar_gpu_seconds', 'tool_runs', 'orchestration_runs')),
  quantity DOUBLE PRECISION NOT NULL,
  unit_cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
  meta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pg_usage_events_owner ON usage_events (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS stripe_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  processed_at BIGINT NOT NULL
);
