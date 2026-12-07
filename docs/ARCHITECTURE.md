# Persona Agents — architecture

Status: implemented baseline, 2026-12-07. This document records the decisions
that are in the code, not a proposal. `docs/ARCHITECTURE_UPGRADE_PLAN.md` holds
the milestone plan and the gap analysis; this file holds the resulting shape.

## 1. Shape

```
Channels            Runtime                      Embodiment            Execution
WhatsApp/Telegram ─┐                            ┌ STT (browser/cloud)  ┌ Browser worker
Slack/Discord/SMS ─┤                            │ TTS (browser/sidecar)│ OS bridge
Email / web widget ─┼─► Channel gateway ─► Turn ─┼ Avatar renderer      ┼ Policy engine
Twilio voice call  ─┘   (normalize, auth)  loop  │ Lip-sync timeline    │ Approval queue
                                             │   └ Voice clone profile  │ Audit log
                                             ▼                          │ Kill switch
                                        Model router ──────────────────┘
                                        (Claude / OpenAI-compatible / scripted)
                                             │
                                        Memory + skills
                                             │
                                        Web console (Hono + React)
```

One Node process serves the API and the UI. Every surface — video call, ambient
HUD, command center, guided wizard, messaging channel, phone call — reaches the
same turn pipeline and the same policy gate. There is no second execution path
for "remote" or "voice" requests.

## 2. Decisions and why

### 2.1 One process, one port

`src/server/index.ts` mounts `/api/*` on Hono and everything else on Vite in
development or `dist/` in production. A separate API service would add a network
hop to every turn and a second place to enforce origin checks. The cost is that
horizontal scaling needs a shared database; that is the Tier C path, not the
local product.

### 2.2 Turn pipeline, not an agent framework

`src/server/turns.ts` does one thing per turn: record the user message, trim an
interrupted reply to what was heard, retrieve memory and skills, stream the
brain, extract tool directives, and persist the result. A general agent
framework would hide the ordering that the safety properties depend on. The
pipeline is a plain async function with an injectable brain, which is why 26
turn tests run without a model.

### 2.3 Tools are declared data, executed through one gate

`src/server/tools/registry.ts` declares each tool with a Zod schema, a tier, a
category, and a human summary. `src/server/tools/executor.ts` is the only caller
of `spec.execute`. A tool cannot be invoked by name from the model without
passing validation, policy, and (for Tier 2/3) approval. Adding a tool is a
registry entry, not a core change.

Tool directives are parsed from the reply as `[[TOOL:name|{json}]]` and stripped
from the spoken text, so a directive is never read aloud.

### 2.4 Policy is a pure function

`evaluatePolicy` takes `{ toolTier, agentMaxTier, channel, killSwitchActive }`
and returns `allow | require_approval | block` plus whether out-of-band
confirmation and a typed code are required. It has no I/O, so every combination
is unit-testable. Tier 2 and Tier 3 never auto-execute regardless of the agent's
maximum tier or the channel — that is the anti-spoofing rule from the multimodal
fusion paper, enforced in one place.

### 2.5 Audit log is hash-chained

`src/server/tools/auditLog.ts` writes `entry_hash = SHA256(prev_hash | id |
owner | tool | tier | args | created_at)` per owner. `verifyChain` recomputes it,
so a deleted or edited row is detectable. Secret-shaped keys are redacted before
storage. The log is the undo and incident record, not a debug stream.

### 2.6 Kill switch is three-way and in-process

`src/server/tools/killSwitch.ts` aborts every tracked `AbortController` for an
owner, marks pending and running executions aborted, and latches until reset.
It is reachable from the web UI (`KillSwitchButton`), a spoken phrase
(`isSpokenKillCommand`), and `/stop` on any bound channel. Because it aborts the
same controllers the workers use, it does not depend on a worker cooperating.

### 2.7 Brain is an interface with a scripted fallback

`src/server/brain/types.ts` defines `Brain`. Claude, OpenAI-compatible
(ChatGPT, Cursor, Antigravity, OmniRoute), and a scripted brain implement it. A
named brain never silently falls back: a missing key refuses startup, and a
failed reply surfaces as an error. The scripted brain exists so the product is
demoable with zero credentials, not as a hidden substitute.

### 2.8 Embodiment is optional and degrades

`src/server/avatars/sidecarClient.ts` and `src/server/voice/voiceEngine.ts` probe
their sidecars with a short timeout and report capabilities. The browser
renderer (SVG/canvas) and browser speech are always available. A GPU sidecar
upgrades quality; its absence never fails a call. This keeps Tier A laptops
first-class.

### 2.9 SQLite first, Postgres portable

`src/server/db.ts` uses `node:sqlite` in WAL mode with additive migrations.
`src/server/db/postgresSchema.sql` mirrors the schema for the multi-tenant tier.
The repository interfaces (`ConversationRepo`, `AgentRepo`, …) are the seam, so
the storage engine is replaceable without touching routes.

### 2.10 Ownership by cookie, accounts on top

An unguessable `tandem_owner` cookie owns data in local mode. Accounts
(`src/server/auth/`) add users, workspaces, and RBAC; the cookie remains the
anonymous path. Cross-tenant reads return `403 not_shared`, the same response as
a nonexistent id, so ids cannot be probed.

## 3. Data model

| Table | Purpose | Key columns |
|---|---|---|
| `conversations`, `messages` | transcript and call state | `owner_id`, `persona_id`, `status`, `interrupted` |
| `agents` | custom personas | `system_prompt`, `max_autonomy_tier`, `avatar_mode`, `tool_allowlist_json` |
| `avatar_assets` | photo-derived avatars | `mode`, `photo_count`, `consent_attested`, `status` |
| `voice_profiles` | TTS and cloning | `provider`, `cloning_consent`, `domain_vocab_json` |
| `memories` | episodic and semantic facts | `kind`, `importance`, `source_conversation_id` |
| `skills` | reusable procedures | `trigger_phrase`, `required_tier`, `verified` |
| `channel_bindings` | linked messaging identities | `platform`, `agent_id`, `allow_remote_tools` |
| `tool_executions` | audit chain | `tier`, `status`, `prev_hash`, `entry_hash` |
| `department_packs`, `usage_events`, `subscriptions` | packs, metering, billing | `pack_id`, `metric`, `quantity` |

Timestamps are epoch milliseconds (`INTEGER`). Ids are UUIDv4 except seeded
personas (`mara`, `idris`), which are stable slugs.

## 4. Latency budget

Target: under one second from end of user speech to first audible syllable.

| Stage | Budget | Where |
|---|---|---|
| Speech recognition finalization | 150–300 ms | browser Web Speech, or streaming STT adapter |
| Request + auth + rate limit | < 20 ms | Hono middleware |
| Memory/skill retrieval | < 10 ms | SQLite indexed query |
| Model first token | 300–600 ms | provider; low reasoning effort |
| Sentence chunk + TTS start | 50–150 ms | `src/shared/sentences.ts`, speaker adapter |

The reply is spoken sentence by sentence as it streams, so perceived latency is
first-sentence latency, not full-reply latency. A sidecar TTS adds a network hop
and is measured separately in the settings diagnostics.

## 5. Extension points

- **New tool:** add a `defineTool` entry in `registry.ts` with a tier and schema.
- **New channel:** implement an adapter that produces `ChannelInboundInput` and
  consumes `ChannelInboundResult`; bind it in `channelsRepo`.
- **New brain:** implement `Brain` and register it in `brain/providers.ts`.
- **New pack:** add a definition to `packs/catalog.ts` with agents, a starter
  skill, and compliance config.
- **New embodiment:** implement the renderer against the viseme/blendshape
  timeline; the call engine does not change.

## 6. Deployment tiers

| Tier | Hardware | What runs |
|---|---|---|
| A | 8–16 GB laptop, no GPU | full UI, tools, channels, cloud models, browser avatar and speech |
| B | NVIDIA 8 GB+ or Apple Silicon | A plus local voice clone, neural lip-sync, photoreal twin sidecars |
| C | Kubernetes, Postgres, LiveKit | multi-tenant workspaces, WebRTC/SIP at scale, isolated execution sandboxes |

## 7. What is deliberately not here

- No shell tool. The OS bridge exposes six allow-listed apps and a draft folder.
- No always-on screen capture. One frame per turn, opt-in, never stored.
- No autonomous live trading. Paper mode is the default and live orders are
  Tier 3.
- No clinical decision-making. The CRO pack drafts documents and requires human
  sign-off.
- No third-party code copied into `src/`. See `docs/research/`.
