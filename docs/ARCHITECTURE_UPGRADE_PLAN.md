# Nuance Lab / Tandem — Architecture Upgrade Plan (Milestone 0)

> **Status:** Milestone 0 Blueprint (Pre-Implementation — Awaiting Approval)  
> **Target Codebase:** `c:\Users\nchot\Nuance Lab` (`tandem` v0.1.0)  
> **Verified Baseline:** `npm run typecheck` (0 errors) and `npm test` (15 test files, 435 tests passed)

---

## 1. Executive Summary & Baseline Codebase Gap Analysis

### 1.1 Current Baseline (`tandem` v0.1.0)
Tandem is a clean, well-tested, single-process conversational-avatar web application running on **Node >= 24.3**, **TypeScript 5.9**, **Hono 4.13**, **React 19**, **React Router 7**, **Vite 8**, **Zod 4.6**, and **`node:sqlite`**, with **`@anthropic-ai/sdk`** and **`openai`** SDKs (`package.json`).

Observed baseline capabilities across `src/shared`, `src/server`, and `src/client`:
- **Single-Process Server (`src/server/index.ts`, `src/server/app.ts`):** Serves `/api/*` via Hono and static/Vite UI on `127.0.0.1:5180` (`src/server/config.ts`). Enforces `sameOriginOnly()`, `bodyLimit` (600 KB), and multi-bucket rate limiting (`general`, `create`, `turns`, `allTurns`).
- **Persistence (`src/server/db.ts`, `src/server/repo.ts`):** SQLite WAL database (`data/tandem.db`) with two tables: `conversations` and `messages`. Anonymous ownership is tracked via an `httpOnly` `tandem_owner` cookie (`src/server/owner.ts`).
- **Personas & Prompting (`src/shared/personas.ts`, `src/server/brain/prompt.ts`):** Two hardcoded personas (`mara`, `idris`) with static SVG styling, browser TTS voice preferences, and a speech-first system prompt (`buildSystemPrompt`).
- **Brain Routing (`src/server/brain/`):** Supports `claude` (`claude-opus-5-5`), `chatgpt`, `cursor`, `antigravity`, `omniroute` (via OpenAI-compatible protocol), and a zero-credential `scripted` fallback. Supports optional single-frame camera input (`CameraFrame` JPEG up to 400k base64 chars).
- **Live Call Engine (`src/client/call/engine.ts`, `state.ts`, `speechTracker.ts`):** Pure-function state machine managing Web Speech API recognition (`src/client/call/adapters/recognizer.ts`), sentence-chunked `speechSynthesis` playback (`speaker.ts`), echo rejection (`src/shared/echo.ts`), barge-in interruption tracking (`heardText` truncation on server), and a requestAnimationFrame SVG `<AvatarFace>` driven by viseme timelines (`src/client/components/AvatarFace.tsx`, `src/shared/visemes.ts`).

### 1.2 Gap Analysis Matrix

| Dimension | Current Tandem State (`v0.1.0`) | Target Commercial Platform | Key Architectural Delta |
|---|---|---|---|
| **1. Personas & Avatars** | 2 hardcoded SVG faces (`mara`, `idris`) in `src/shared/personas.ts`; rule-based viseme mouth interpolation. | DB-backed custom agents; **Auto-Generated 3D/Stylized Avatar** + **Photorealistic Twin** from 1–5 uploaded user photos; 60fps ARKit blendshapes & probabilistic motion. | Add `agents` & `avatar_assets` tables, photo-to-avatar pipeline, unified `<AvatarRenderer>` (SVG / Three.js WebGL / GPU WebRTC stream), and Python GPU sidecar. |
| **2. Voice & Real-Time Media** | Browser Web Speech API (Chrome/Edge only) + `window.speechSynthesis`; turn-based half-duplex HTTP SSE. | Full-duplex speech-to-speech with natural barge-in, zero-shot voice cloning, noisy-room resilience, and live WebRTC/SIP calling. | Add streaming STT/TTS server adapters, Voicebox-compatible voice cloning sidecar, PersonaPlex full-duplex bridge, and LiveKit + Twilio/SIP gateway. |
| **3. UI & Interfaces** | Single web video-call layout (`LivePage`, `HomePage`, `ConversationsPage`, `SettingsPage`). | **1-Click Interface Switcher** sharing one live session/memory: (1) Video Call, (2) Ambient Desktop HUD, (3) Multi-Agent Command Center, (4) Guided Non-Technical Wizard. | Introduce `InterfaceSwitcher`, shared session/agent state store, compact overlay HUD, approval/log Command Center, and zero-jargon setup wizards. |
| **4. Tool Use & Execution** | Pure text/vision chat stream (`streamReply` in `src/server/turns.ts`); zero tool execution. | Agentic tool-calling loop able to open/operate installed Windows apps, manage scoped files, and drive multi-step browser tasks online. | Add tool registry, agentic loop in `turns.ts` with SSE tool/approval events, Playwright isolated browser worker, and scoped Windows OS bridge. |
| **5. Safety & Governance** | Rate limiter + `sameOriginOnly()` + `LIMITS.turnTextMax` (2000). | Defense-in-depth **4-Tier Permission Policy**, Human-in-the-Loop Approval Queue, **3-Way Kill Switch**, multimodal anti-spoofing, immutable hash-chained audit log. | Build `policyEngine`, `approvalQueue`, `killSwitch`, `auditLog`, sandboxing/allowlists, and out-of-band confirmation for Tier 2/3 actions. |
| **6. Memory, Learning & Multi-Agent** | Stateless across calls; 40-turn sliding window (`LIMITS.historyTurns = 40`). | Persistent semantic & episodic memory per user/agent; self-improving reusable skill library; coordinated multi-agent supervisor/worker teams. | Add `memories` + `skills` tables, vector/BM25 hybrid retrieval, post-task skill extraction loop, and OpenMausBot-style agent delegation. |
| **7. Channels & Remote Access** | Browser-only localhost/HTTPS UI. | Omnichannel messaging (WhatsApp, Telegram, Slack, Discord, SMS, Email) + inbound/outbound **voice calls** commanding computer/online agents. | Add unified Channel Gateway normalizing inbound text/audio/calls into the same workspace, policy engine, and agent runtime. |
| **8. Commercialization & Verticals** | Anonymous `tandem_owner` cookie; single SQLite DB; no billing or vertical packs. | Multi-tenant Auth/RBAC, usage metering/quotas, Stripe billing, and installable **Vertical Department Packs** (Marketing/Social Video, Research, Trading, CRO). | Add `users`, `workspaces`, `usage_events`, `subscriptions`, `department_packs`, Postgres adapter, and compliance/risk guardrails per vertical. |

---

## 2. Reference Repository Pattern Extraction & License Compliance Matrix

> **Commercial Hygiene Rule:** Code from non-commercial (`CC BY-NC 4.0`), custom source-available, or GPL-bundled binaries MUST NOT be copied into our commercial codebase. Where a license restricts commercial redistribution, we extract **clean-room architectural patterns only** or isolate strictly out-of-process behind explicit open API boundaries where permitted.

| Repository | Primary Tech Stack | License & Commercial Status | Commercial Compliance Verdict | Specific Architectural Patterns to Extract |
|---|---|---|---|---|
| [`aaryansachdeva/unclaw-cli`](https://github.com/aaryansachdeva/unclaw-cli) | JS / Node.js CLI | Open-source repository; **verify exact `LICENSE` file in repo before any direct code reuse** | **Pattern/Protocol Extraction (verify before vendoring)** | Agent-to-avatar MCP/skill bridge, `/unclaw` command routing from CLI coding/task agents into a live visual avatar companion, and automated avatar onboarding workflow. |
| [`aaryansachdeva/unreal-text2face`](https://github.com/aaryansachdeva/unreal-text2face) | Python, PyTorch, Unreal Engine C++/LiveLink | **MIT License** (code); Express4D dataset has separate terms if retraining | **Commercially Safe (Code); verify checkpoint/dataset terms** | HTTP sidecar keeping GPU model resident in memory; stage-direction/emotion text → **61-channel Apple ARKit blendshape** stream for expressive non-verbal reactions. |
| [`aaryansachdeva/unreal-audio2lipsync`](https://github.com/aaryansachdeva/unreal-audio2lipsync) | Python, PyTorch, `torchaudio` (HuBERT-Large + 8-layer Transformer) | **MIT License** (code); verify Hugging Face `best.pt` weights terms | **Commercially Safe (Code); verify model weight terms** | Mono 16 kHz audio → **52-channel ARKit blendshapes at 60 fps** via sidecar; upgrades Tandem's rule-based `visemes.ts` to neural frame-accurate mouth/jaw/cheek motion. |
| [`NVIDIA/personaplex`](https://github.com/NVIDIA/personaplex) | Python, PyTorch (Moshi-based full-duplex S2S) | **MIT License** (code) + **NVIDIA Open Model License** (weights; permits commercial use under NVIDIA terms) | **Commercially Safe (comply with NVIDIA Open Model terms)** | Full-duplex speech-to-speech architecture: simultaneous listening + speaking, zero-gap natural interruption/barge-in, text persona conditioning, and audio voice conditioning. |
| [`jamiepine/voicebox`](https://github.com/jamiepine/voicebox) | Local-first Voice Studio + MCP Server | **MIT License** (source); **WARNING: official binaries bundle GPL-3.0 deps (`pedalboard`, `espeak-ng`, `piper_phonemize`)** | **High License Risk if bundling binaries — DO NOT bundle GPL-3.0 binaries in proprietary installers** | Zero-shot voice cloning UX, multi-engine TTS router, system-wide dictation, and **MCP voice server** pattern. In our commercial build, connect only out-of-process or substitute Apache-2.0/MIT TTS + phonemizers. |
| [`titechprabhasolutions/Brahma-Echo`](https://github.com/titechprabhasolutions/Brahma-Echo) | Python Windows desktop assistant, WebSockets, mDNS | **Custom source-available license** + explicit trademark restrictions | **DO NOT COPY CODE — Clean-Room Inspiration Only** | Windows-first desktop assistant UX, screen-aware context capture, document generation workflows, and local companion pairing (`Brahma Connect` mDNS + WebSockets pattern). |
| [`FatihMakes/Mark-LVIII`](https://github.com/FatihMakes/Mark-LVIII) | Python / PyQt, Gemini Live API | **CC BY-NC 4.0 (Strictly Non-Commercial)** | **ZERO CODE REUSE — Clean-Room UX Inspiration Only** | Switchable JARVIS-style Ambient HUD overlay, live screen parsing UX, voice-triggered desktop workflow orchestration. |
| [`milind-soni/OpenMausBot`](https://github.com/milind-soni/OpenMausBot) | TypeScript, Node.js, Electron | Dual-tier: **Core is Apache 2.0**; `/enterprise` is **Enterprise License (restricted)** | **Core Apache-2.0 Safe; STRICTLY EXCLUDE `/enterprise`** | Local-first "team of agents" chat layout, Bring-Your-Own-Agent CLI/API adapter abstraction, and VM/sandboxed command & file execution harness. |
| [`nousresearch/hermes-agent`](https://github.com/nousresearch/hermes-agent) | Python / Self-hosted autonomous agent | **MIT License** | **Commercially Safe** | Persistent cross-session memory architecture and **self-improving skill-learning loop** that extracts reusable skills from completed user tasks. |
| [`openclaw/openclaw`](https://github.com/openclaw/openclaw) | TypeScript / Self-hosted agent & channel gateway | **MIT License** | **Commercially Safe** | Unified omnichannel gateway (WhatsApp, Telegram, Discord, Slack) routing authenticated remote messages into safe local OS/browser tool execution. |

---

## 3. Local Research Paper Synthesis (`C:\Users\nchot\OneDrive\Desktop\Naunce Lab`)

All **24 PDFs** in `C:\Users\nchot\OneDrive\Desktop\Naunce Lab` belong to the research corpus of **Karren Dai Yang** (MIT, Niantic, Apple ML Research, Meta Reality Labs) and collaborators. They fall into four actionable clusters:

- **Cluster A (9 papers):** Speech-driven 3D facial motion, consumer-device FastSR-NeRF rendering, multimodal video-text-speech synchronization, agentic multi-speaker alignment, noisy speech codecs, and single-source adversarial defense. **Directly powers Pillars 1, 3, and 4.**
- **Cluster B (3 papers):** Personalized & zero-shot LLM-synthesized domain ASR adaptation and atypical-speech hypernetworks. **Directly powers Pillars 3 and 6 (CRO/Trading jargon recognition).**
- **Cluster C (4 papers):** Interventional causal DAG discovery and budgeted experimental design (`ABCD-Strategy`). **Powers Pillar 6 V2 analytical tools for Research, Marketing A/B budgets, and CRO trial design.**
- **Cluster D (8 papers):** Overparameterized autoencoder memorization theory + optimal transport & computational biology lineage/molecular papers. **Actionable engineering takeaway:** `1810.10333v3` provides a critical overfitting guardrail for 1–5 photo avatar encoders; the remaining 7 bio/chem papers serve as **CRO domain context & V2 reference only** (not part of the core conversational UI).

### Complete 24-Paper Index & Integration Matrix

| # | Filename | Paper Title & Venue | Core Technique | Target Subsystem | Practical Feasibility (Local vs. Cloud) | Priority |
|---|---|---|---|---|---|---|
| 1 | `Yang_Probabilistic_Speech-Driven_3D_Facial_Motion_Synthesis_New_Benchmarks_Methods_and_CVPR_2024_paper.pdf` | *Probabilistic Speech-Driven 3D Facial Motion Synthesis: New Benchmarks, Methods, and Applications* (CVPR 2024) | Probabilistic one-to-many speech-to-3D-face motion modeling capturing diverse speaking styles & micro-expressions | Pillar 1: Avatar Motion & Expression Engine | Local GPU (8GB+ VRAM) or Cloud GPU Sidecar | **P0 High** |
| 2 | `Lin_FastSR-NeRF_Improving_NeRF_Efficiency_on_Consumer_Devices_With_a_Simple_WACV_2024_paper.pdf` | *FastSR-NeRF: Improving NeRF Efficiency on Consumer Devices With a Simple Super-Resolution Pipeline* (WACV 2024) | Low-res NeRF + lightweight super-resolution with random patch sampling (10–23× speedup on consumer hardware) | Pillar 1: Photorealistic Twin Renderer | Consumer GPU / Apple Silicon / Cloud GPU | **P0 High** |
| 3 | `2411.17690v4.pdf` | *Mechanisms of Multimodal Synchronization: Insights from Decoder-Based Video-Text-to-Speech Synthesis* (Visatronic) | Unified decoder-only multimodal transformer embedding video, text, and speech in a shared subspace | Pillars 1 & 3: Lip-Synced Speech Synthesis | GPU Sidecar / Cloud Worker | **P0 High** |
| 4 | `2512.16250v1.pdf` | *AMUSE: Audio-Visual Benchmark and Alignment Framework for Agentic Multi-Speaker Understanding* | Multi-speaker dialogue attribution, role tracking, and temporal audio-visual event grounding (RAFT) | Pillars 3 & 5: Multi-Speaker Calls & Screen/Cam Grounding | Cloud / Local GPU | **P0 High** |
| 5 | `2203.17263v1.pdf` | *Audio-Visual Speech Codecs: Rethinking Audio-Visual Speech Enhancement by Re-Synthesis* | Visual lip-cue-assisted neural speech codec re-synthesis for noisy acoustic environments | Pillar 3: Noisy-Room Voice Calls & Barge-In | Local GPU / Cloud | **P1 Med-High** |
| 6 | `Yang_Defending_Multimodal_Fusion_Models_Against_Single-Source_Adversaries_CVPR_2021_paper.pdf` | *Defending Multimodal Fusion Models Against Single-Source Adversaries* (CVPR 2021) | Hardening multimodal fusion against single-channel corruption/spoofing (e.g., spoofed audio or adversarial frame) | Pillar 4: Security Policy & Anti-Spoofing Guard | CPU/GPU Policy Middleware | **P1 Med-High** |
| 7 | `2310.15130v2.pdf` | *Novel-View Acoustic Synthesis From 3D Reconstructed Rooms* | Room-geometry-conditioned acoustic impulse & spatial audio synthesis | Pillars 1 & 3: Spatial Avatar Audio Presence | GPU Sidecar | **P2 (V2)** |
| 8 | `2006.06175v2.pdf` | *Telling Left from Right: Learning Spatial Correspondence of Sight and Sound* (CVPR 2020) | Self-supervised stereo audio-visual spatial correspondence | Pillar 3: Spatial Speaker Grounding | Local / Cloud | **P2 (V2)** |
| 9 | `136970266.pdf` | *Camera Pose Estimation and Localization with Active Audio Sensing* | Active audio sensing + Mixture-of-Experts learned gating between audio and visual streams | Pillar 3: Audio-Visual Reliability Gating | GPU Sidecar | **P2 (V2)** |
| 10 | `2303.14885v1.pdf` | *Text is All You Need: Personalizing ASR Models using Controllable Speech Synthesis* | Controllable TTS synthetic audio generation to personalize ASR to rare/custom vocabulary | Pillars 3 & 6: Custom Names & Domain Jargon ASR | Offline / Cloud Adaptation | **P0 High** |
| 11 | `2309.10707v1.pdf` | *Corpus Synthesis for Zero-Shot ASR Domain Adaptation using Large Language Models* | LLM-generated domain text + TTS for zero-shot ASR adaptation (CRO terminology, stock tickers, brands) | Pillar 6: CRO, Trading & Marketing Voice Accuracy | Offline / Cloud Pipeline | **P0 High** |
| 12 | `2406.04240v4.pdf` | *Hypernetworks for Personalizing ASR to Atypical Speech* | Utterance-level meta-learned hypernetwork adaptation for accented or atypical speech | Pillar 3: Inclusive Voice Accessibility | GPU Sidecar / Cloud | **P1 Medium** |
| 13 | `1705.10220v2.pdf` | *Permutation-based Causal Inference Algorithms with Interventions* | Nonparametric causal DAG discovery combining observational and interventional data | Pillar 6: Research & CRO Analytics Worker (V2) | Python Analytics Worker | **P2 (V2)** |
| 14 | `1802.06310v3.pdf` | *Characterizing and Learning Equivalence Classes of Causal DAGs under Interventions* | Interventional Markov equivalence characterization for causal graphs | Pillar 6: Research & CRO Hypothesis Validation (V2) | Python Analytics Worker | **P2 (V2)** |
| 15 | `1902.10347v1.pdf` | *ABCD-Strategy: Budgeted Experimental Design for Targeted Causal Structure Discovery* | Sequential optimal intervention selection under strict experiment budget constraints | Pillar 6: CRO Trial Design & Marketing A/B Allocation | Python Analytics Worker | **P1 (V2)** |
| 16 | `s41467-021-21056-z.pdf` | *Causal network models of SARS-CoV-2 expression and aging to identify candidates for drug repurposing* (Nat. Comms 2021) | Applied causal network analysis for drug repurposing | Pillar 6: CRO Literature/Biomarker Reference Case | Reference Workflow | **P2 (V2)** |
| 17 | `1810.10333v3.pdf` | *Memorization in Overparameterized Autoencoders* | Proves overparameterized autoencoders memorize training samples rather than learning generalizable manifolds | Pillar 1: Regularization Guardrail for 1–5 Photo Encoders | Design / Training Guardrail | **P1 Medium** |
| 18 | `1810.11447v2.pdf` | *Scalable Unbalanced Optimal Transport using Generative Adversarial Networks* (ICLR 2019) | GAN-based unbalanced optimal transport matching | CRO Bio-Analytics Reference | Offline Python Worker | **P3 Ref** |
| 19 | `1902.03515v1.pdf` | *Multi-Domain Translation by Learning Uncoupled Autoencoders* | Shared latent alignment across unpaired modalities | Cross-Modal Latent Alignment / CRO Reference | Offline Python Worker | **P3 Ref** |
| 20 | `2007.12098v3.pdf` | *Optimal Transport using GANs for Lineage Tracing* | Latent OT trajectories across unpaired distributions | CRO Cellular Analytics Reference | Offline Python Worker | **P3 Ref** |
| 21 | `file.pdf` | *Predicting cell lineages using autoencoders and optimal transport (ImageAEOT)* (PLOS Comp Biol 2020) | Convolutional VAE + Sinkhorn optimal transport on imaging data | CRO Cellular Imaging Reference | Offline Python Worker | **P3 Ref** |
| 22 | `s41467-020-20249-2.pdf` | *Multi-domain translation between single-cell imaging and sequencing data using autoencoders* (Nat. Comms 2020) | Multimodal autoencoding across imaging & transcriptomics | CRO Multi-Omics Reference | Offline Python Worker | **P3 Ref** |
| 23 | `Yang_Mol2Image_Improved_Conditional_Flow_Models_for_Molecule_to_Image_Synthesis_CVPR_2021_paper.pdf` | *Mol2Image: Improved Conditional Flow Models for Molecule to Image Synthesis* (CVPR 2021) | Conditional normalizing flows for structure-to-image synthesis | CRO Drug-Discovery Visualization Reference | Offline Python Worker | **P3 Ref** |
| 24 | `2023.01.23.525198v1.full.pdf` | *Systematically characterizing the roles of E3-ligase family members in inflammatory responses with massively parallel Perturb-seq* (bioRxiv 2023) | Perturb-seq functional genomics screening | CRO Domain Context Reference | Reference Only | **P3 Ref** |

---

## 4. Target System Architecture, Data Models, Safety & Monetization

### 4.1 High-Level System Architecture

```mermaid
flowchart TD
    subgraph Clients["Multi-Interface Client Shell (Shared Live State)"]
        M1["Mode 1: Face-to-Face Video Call"]
        M2["Mode 2: Ambient Desktop HUD Overlay"]
        M3["Mode 3: Multi-Agent Command Center"]
        M4["Mode 4: Guided Non-Technical Wizard"]
        IS["1-Click Interface Switcher"]
        IS --> M1
        IS --> M2
        IS --> M3
        IS --> M4
    end

    subgraph Channels["Omnichannel & Telephony Gateway (OpenClaw Pattern)"]
        CH1["WhatsApp / Telegram / Slack / Discord"]
        CH2["SMS & Email Bridge"]
        CH3["LiveKit WebRTC & Twilio/SIP Voice Calls"]
    end

    subgraph Control["Control Plane (Hono API + Node 24+)"]
        API["REST + SSE + WebSocket Gateway"]
        AUTH["Auth / Workspaces / RBAC"]
        METER["Usage Metering & Stripe Billing"]
    end

    subgraph Orchestrator["Multi-Agent Runtime (Hermes + OpenMausBot Patterns)"]
        ROUTER["Supervisor & Agent Router"]
        MEM["Persistent Semantic/Episodic Memory"]
        SKILL["Self-Improving Skill Library"]
        PACKS["Vertical Department Packs (Marketing, Research, Trading, CRO)"]
    end

    subgraph Safety["Defense-in-Depth Safety Plane"]
        POL["4-Tier Permission Policy Engine"]
        APP["Human-in-the-Loop Approval Queue"]
        KILL["3-Way Kill Switch (Hotkey / Voice / Mobile)"]
        AUDIT["Hash-Chained Immutable Audit Log"]
    end

    subgraph Execution["Sandboxed Execution Workers"]
        BRW["Playwright Isolated Browser Worker"]
        OSB["Scoped Windows OS & App Bridge"]
        SBX["Container / MicroVM Code Sandbox"]
    end

    subgraph Sidecars["Multimodal Avatar & Voice Sidecars"]
        AV["Photo-to-Avatar Studio (Stylized 3D + Photorealistic Twin)"]
        REN["Blendshape / Probabilistic Motion / FastSR-NeRF Renderer"]
        VOX["Full-Duplex Voice + Cloning (PersonaPlex / Permissive Voicebox)"]
    end

    Clients --> API
    Channels --> API
    API --> AUTH
    API --> METER
    API --> ROUTER
    ROUTER --> MEM
    ROUTER --> SKILL
    ROUTER --> PACKS
    ROUTER --> POL
    POL --> APP
    POL --> AUDIT
    KILL --> ROUTER
    KILL --> Execution
    APP --> Execution
    Execution --> BRW
    Execution --> OSB
    Execution --> SBX
    ROUTER --> Sidecars
    AV --> REN
    Sidecars --> Clients
    Sidecars --> CH3
```

### 4.2 Hardware Deployment Tiers

| Tier | Target Hardware | Capabilities Enabled | Avatar & Voice Strategy |
|---|---|---|---|
| **Tier A: Standard Windows Laptop (CPU-only)** | 8–16 GB RAM, no dedicated GPU | Full 4-mode UI, multi-agent orchestration, persistent memory, Playwright browser tasks, scoped Windows OS app automation, messaging channels, Stripe-metered cloud APIs. | WebGL/Three.js stylized 3D rigged avatar (or SVG fallback) driven by phoneme/viseme + lightweight facial blendshapes; cloud LLM/STT/TTS. |
| **Tier B: Consumer GPU Workstation (8–24 GB VRAM)** | Windows PC w/ NVIDIA RTX 3060–4090 or Apple Silicon | Everything in Tier A + local private inference, zero-shot voice cloning, 60fps HuBERT ARKit lip-sync, photorealistic FastSR-NeRF/2D-talking-head twin, optional PersonaPlex full-duplex server. | Local Python FastAPI GPU sidecar (`sidecars/avatar-engine` & `sidecars/voice-engine`). |
| **Tier C: Cloud SaaS Multi-Tenant** | Kubernetes / GPU worker pool + Postgres + LiveKit | Multi-user workspaces, WebRTC/SIP phone calling at scale, autoscaled GPU avatar streaming, isolated microVM/Docker execution sandboxes, enterprise SSO & audit exports. | LiveKit WebRTC room + GPU avatar/voice worker nodes + remote desktop/browser sandboxes. |

### 4.3 Database Schema Evolution (SQLite-First → PostgreSQL Portable)

Existing `conversations` and `messages` tables (`src/server/db.ts`) remain intact for backward compatibility and gain `workspace_id`, `agent_id`, and `channel` columns via additive migrations. New core tables:

1. **`users` & `workspaces` & `workspace_members`:** Multi-tenant identity, roles (`owner`, `admin`, `operator`, `viewer`), and `tandem_owner` cookie migration path.
2. **`agents`:** Replaces hardcoded `PERSONAS`. Stores `id`, `workspace_id`, `name`, `role`, `system_prompt`, `avatar_asset_id`, `voice_profile_id`, `brain_override`, `tool_allowlist_json`, `max_autonomy_tier` (0–3), and `pack_id`.
3. **`avatar_assets`:** Stores uploaded source photos (encrypted local/blob path), `mode` (`svg | stylized_3d | photorealistic_twin`), generated mesh/texture/latent IDs, ARKit blendshape calibration, and consent/ownership attestation.
4. **`voice_profiles`:** Stores TTS provider (`browser | cloud | local_voice_sidecar`), reference audio clip ID, cloning consent flag, pitch/rate, and custom ASR jargon vocabulary.
5. **`memories`:** Persistent per-user/per-agent episodic & semantic facts (`kind`, `summary`, `embedding_blob`, `importance`, `source_conversation_id`, `expires_at`).
6. **`skills`:** Hermes-style reusable, versioned workflow definitions (`name`, `trigger_pattern`, `steps_json`, `required_tier`, `success_count`, `verified`).
7. **`channel_bindings`:** Encrypted tokens/webhooks linking `whatsapp`, `telegram`, `slack`, `discord`, `sms`, `email`, or `sip_phone` identities to a workspace and default agent.
8. **`tool_executions` & `approval_requests`:** Every requested action (`tool_name`, `tier`, `args_redacted_json`, `status`, `requested_by_channel`, `approved_by_user_id`, `before_screenshot`, `after_screenshot`, `prev_hash`, `entry_hash`).
9. **`department_packs`, `usage_events`, `subscriptions`:** Installed pack configs, metered resource events (`llm_tokens`, `voice_seconds`, `avatar_gpu_seconds`, `automation_runs`), and Stripe plan/quota state.

### 4.4 Defense-in-Depth Safety & Anti-Spoofing Architecture (Pillar 4)

Agents executing real OS and browser actions MUST pass through a mandatory policy gate before any side effect occurs:

#### 4-Tier Permission Policy
| Tier | Action Scope | Examples | Default Policy |
|---|---|---|---|
| **Tier 0: Read-Only** | Observe allowed screen regions, read allowlisted workspace files, read open browser DOM/URLs. | Summarize screen, check calendar, read PDF, search web. | **Auto-allowed** (within workspace allowlist). |
| **Tier 1: Reversible Local / Draft** | Launch allowlisted local apps, open browser tabs, draft emails/documents, edit files inside sandboxed workspace. | Open Excel/Chrome, draft social post, write report to `workspace/drafts/`. | **Configurable Auto-Approve** (with undo/checkpoint). |
| **Tier 2: External / State-Changing** | Send emails/messages, publish social posts, modify files outside sandbox, submit web forms, install packs. | Send Slack/WhatsApp reply, publish YouTube/TikTok draft, submit form. | **Explicit Human Confirmation Required** (1-click preview card or mobile push). |
| **Tier 3: Financial / Regulated / Destructive** | Execute live financial trades, spend money/checkout, delete files/DB records, submit clinical/CRO regulatory records. | Place live brokerage order, pay invoice, delete folder, finalize CRO eCRF/SOP. | **Mandatory HITL Approval + Out-of-Band 2FA/PIN/Passkey Verification**. |

#### Multimodal Anti-Spoofing & Prompt Injection Defenses
- **Single-Source Adversary Protection (CVPR 2021 Paper #6):** Never authorize Tier 2 or Tier 3 actions purely from a single voice stream or camera/screen input (vulnerable to voice deepfakes, replay attacks, or indirect prompt injection embedded on web pages). Tier 2/3 confirmations require an explicit out-of-band confirmation factor (desktop modal click, mobile app push approval, or passkey/PIN).
- **Indirect Prompt Injection Barrier:** Untrusted web DOM text, incoming emails, and chat messages are wrapped in strict data-delimiter tags and stripped of tool-override authority before reaching the planner.
- **3-Way Emergency Kill Switch:**
  1. **OS Global Hotkey:** `Ctrl+Shift+Esc` (configurable) immediately terminates Playwright contexts and child OS automation processes.
  2. **Spoken Abort Phrase:** High-priority local keyword detector ("Emergency stop all agents") fires immediately during live calls.
  3. **Remote Messaging / Mobile Abort:** Sending `/stop` from any bound WhatsApp/Telegram/SMS channel freezes all workspace agents.
- **Immutable Audit Log:** Every tool invocation writes a hash-chained record (`entry_hash = SHA256(prev_hash || payload)`) with redacted secrets and optional before/after screenshots.

### 4.5 Commercial, Metering & Regulated Vertical Pack Architecture (Pillar 6)

#### Packaging & Metering Model
- **Free Local (BYOK):** Local Tandem UI + 4 modes + SVG/stylized avatar + user's own API keys + local Tier 0/1 automation.
- **Pro Creator:** Cloud high-accuracy STT/TTS, Voice Cloning, Photorealistic Avatar GPU minutes, Messaging Channels + Phone Call bridge.
- **Business Teams:** Multi-seat RBAC workspaces, Multi-Agent Command Center, Brand-Safety Review Queues, Vertical Department Packs.
- **Enterprise / Regulated (CRO & Trading):** Dedicated VPC/self-hosted deployment, SSO/SAML, immutable compliance audit exports, PII/PHI redaction gateway, BAA-ready storage isolation.
- **Metered Dimensions (`usage_events`):** `llm_tokens_in`, `llm_tokens_out`, `voice_stt_tts_sec`, `telephony_sec`, `avatar_gpu_sec`, `browser_os_runs`, `storage_bytes`.

#### Turnkey Vertical Department Packs (Built-In Guardrails)
1. **Autonomous Marketing & Social Video Studio Pack:**
   - Pipeline: Trend research → script & hook generation → avatar/voice video synthesis → FFmpeg/Remotion captioning & assembly → **Brand-Safety Review Queue** → scheduled multi-platform posting.
   - Guardrail: Publishing defaults to Tier 2 approval until the user explicitly enables an approved campaign schedule.
2. **Autonomous Research Analyst Pack:**
   - Pipeline: Deep web & local PDF synthesis (`C:\Users\nchot\OneDrive\Desktop\Naunce Lab` style libraries) → citation-verified briefs → causal hypothesis mapping (`ABCD-Strategy` inspired).
   - Guardrail: Mandatory source attribution; unverified claims flagged automatically.
3. **Trading Operations Pack:**
   - Pipeline: Market data ingestion → strategy research → historical backtesting → **Paper-Trading Execution (Default)**.
   - Guardrail: Hard risk limits (max position size, max daily drawdown circuit breaker) + mandatory **Tier 3 Human Approval + 2FA** before any live brokerage API order. *Disclaimer: Decision-support & execution tooling only; not financial advice.*
4. **Clinical Research Organization (CRO) Operations Pack:**
   - Pipeline: Regulatory/literature monitoring → protocol & SOP drafting assistance → trial-site outreach drafts → document QC & budgeted trial design assistance (`ABCD-Strategy`).
   - Guardrail: **Pre-LLM PII/PHI Redaction Filter** (never send raw patient identifiers to external LLMs), strict tenant isolation, 21 CFR Part 11-aligned timestamped audit logs, and **mandatory Principal Investigator / QA Human Sign-Off** on all outputs (advisory assistant only; never autonomous clinical/medical decision-making).

#### Non-Technical User Experience
- **1-Click Onboarding Wizard:** Plain-English goal picker ("Build my twin", "Automate social videos", "Connect my WhatsApp"), automatic dependency/GPU check, and interactive mic/camera/avatar test.
- **Plain-English Approval Cards:** No JSON or terminal jargon shown by default—e.g., *"Mara wants to open Chrome and upload your video draft to YouTube Studio (Private). [View Preview] [Approve] [Deny]"*.

---

## 5. Phased Implementation Roadmap (Phases 1–6)

Each phase must pass `npm run typecheck`, `npm test`, and phase-specific integration/E2E verification before advancing.

### Phase 1: Dynamic Multi-Agent Core, Persistent Memory & 4-Mode Interface Switcher
- **MVP Scope:**
  - Migrate `personas.ts` from 2 hardcoded personas to DB-backed `agents` CRUD API (`/api/agents`), preserving `mara` and `idris` as seeded defaults.
  - Add `memories` and `skills` SQLite tables + keyword/hybrid memory retrieval injected cleanly into `prompt.ts`.
  - Build `InterfaceSwitcher` in `src/client` supporting 4 synchronized views over one session state: (1) **Video Call**, (2) **Ambient Compact HUD**, (3) **Multi-Agent Command Center**, (4) **Guided Non-Technical Wizard**.
- **V2 Expansion:** Vector embeddings (`sqlite-vec` / `pgvector`), automatic post-call memory summarization & skill extraction.
- **Key Files:** `src/shared/types.ts`, `src/shared/personas.ts`, `src/server/db.ts`, `src/server/repo.ts`, `src/server/agents.ts` (new), `src/server/memory.ts` (new), `src/client/components/InterfaceSwitcher.tsx` (new), `src/client/pages/`.
- **Hardware:** Tier A (CPU-only, existing Node 24 + Vite stack).
- **Verification Gate:** `npm run typecheck`, `npm test` (agent CRUD + memory persistence + existing 435 tests), and Playwright UI test switching across all 4 interface modes without losing active call state.

### Phase 2: Safe Autonomous Computer & Browser Execution Engine
- **MVP Scope:**
  - Add tool-calling loop in `src/server/turns.ts` + new SSE events (`tool_call`, `approval_required`, `tool_result`).
  - Implement `src/server/tools/` (`registry.ts`, `policyEngine.ts`, `approvalQueue.ts`, `auditLog.ts`, `killSwitch.ts`) enforcing the 4-Tier Permission Policy.
  - Implement `browserWorker.ts` (Playwright isolated browser profile) and `osBridge.ts` (allowlisted Windows app launcher + scoped file read/write inside user-selected folders).
  - Add `ApprovalCard` UI in Video Call, HUD, and Command Center.
- **V2 Expansion:** Windows UI Automation (UIA) / screen-region OCR grounding, Docker/microVM sandbox for arbitrary code execution.
- **Key Files:** `src/server/turns.ts`, `src/server/tools/*`, `src/server/workers/*`, `src/client/call/ui/ApprovalCard.tsx`.
- **Hardware:** Tier A (CPU-only + Playwright Chromium).
- **Verification Gate:** Unit tests verifying Tier 2/3 actions ALWAYS block until approved; Kill Switch test aborting an active Playwright task within <500ms; hash-chain integrity test on `auditLog`.

### Phase 3: Photo-to-Avatar Studio & Upgraded Facial Animation Engine
- **MVP Scope:**
  - Add Photo-to-Avatar upload flow (`1–5` photos + consent check) and `avatar_assets` management.
  - **Auto-Generated Stylized 3D Avatar:** Generate parameterized 3D head/avatar in Three.js/WebGL (`<AvatarRenderer>`) driven by upgraded 52-channel blendshape/viseme curves in browser (works on Tier A laptops).
  - **Photorealistic Twin Sidecar Contract:** Define HTTP/WebSocket protocol to optional `sidecars/avatar-engine/` (Python FastAPI) supporting 60fps `unreal-audio2lipsync`-style ARKit blendshapes + probabilistic motion (CVPR 2024) + FastSR-NeRF/2D talking-head GPU rendering.
- **V2 Expansion:** Full real-time WebRTC video track streaming from GPU sidecar via LiveKit + `1810.10333v3` overfitting-regularized 1-shot adaptation.
- **Key Files:** `src/server/avatars/*`, `src/client/components/AvatarRenderer.tsx`, `sidecars/avatar-engine/*` (optional Python service).
- **Hardware:** Tier A for Stylized 3D WebGL; Tier B (8GB+ NVIDIA GPU) for Photorealistic Twin & 60fps neural lip-sync.
- **Verification Gate:** Photo upload validation tests, WebGL fallback rendering test on headless browser, and sidecar contract mock + healthcheck tests.

### Phase 4: Full-Duplex Voice, Voice Cloning & Omnichannel Messaging/Calling
- **MVP Scope:**
  - Decouple STT/TTS from browser-only Web Speech via server streaming adapters (works in Firefox/Safari/headless/telephony).
  - Add Voicebox-compatible out-of-process HTTP/MCP voice cloning adapter (avoiding GPL-3.0 binary bundling).
  - Add OpenClaw-inspired Channel Gateway (`src/server/channels/`) starting with Telegram + Slack/Discord + Webhook adapter, plus Twilio/LiveKit WebRTC voice-call bridge routing spoken commands through the exact same Phase 2 Safety Plane.
- **V2 Expansion:** WhatsApp Business, SMS/Email bridges, PersonaPlex full-duplex local/cloud S2S model, and LLM-synthesized domain ASR jargon adaptation (Papers #10–12).
- **Key Files:** `src/server/voice/*`, `src/server/channels/*`, `src/client/call/adapters/`.
- **Hardware:** Tier A (with cloud STT/TTS/Twilio); Tier B for local Voicebox/PersonaPlex inference.
- **Verification Gate:** Simulated inbound Telegram/voice-call webhook tests verifying Tier 2 actions cannot auto-execute from voice/chat alone without out-of-band confirmation.

### Phase 5: Multi-Agent Orchestration & Monetizable Vertical Department Packs
- **MVP Scope:**
  - Implement OpenMausBot-style supervisor/worker agent delegation (`src/server/orchestrator/`) + Hermes-style reusable skill promotion (`skills` table).
  - Build Pack Loader (`packs/schema.ts`) and ship first 2 Vertical Packs end-to-end: **Marketing & Social Video Studio** + **Autonomous Research Analyst**, followed by **Trading Operations** (paper-trading default + circuit breakers) and **CRO Operations** (PHI redaction + 21 CFR Part 11 audit trail).
- **V2 Expansion:** `ABCD-Strategy` budgeted experiment optimizer (Paper #15), AMUSE multi-speaker meeting agent (Paper #4), and user-sharable Pack Marketplace.
- **Key Files:** `src/server/orchestrator/*`, `packs/*`, `src/client/pages/PacksPage.tsx`.
- **Hardware:** Tier A/B/C depending on pack media rendering load.
- **Verification Gate:** End-to-end orchestration tests for multi-agent handoff, PHI redaction unit tests for CRO pack, and paper-trading risk-limit circuit-breaker tests for Trading pack.

### Phase 6: Commercial SaaS Foundations, Metering, Billing & Desktop Packaging
- **MVP Scope:**
  - Add multi-user Auth (email/OAuth/passkey), workspace RBAC, usage metering ledger (`usage_events`), quota enforcement middleware, and Stripe subscription/webhook integration.
  - Add PostgreSQL repository adapter (`src/server/db/postgres.ts`) alongside SQLite for local mode.
  - Package Windows Desktop app (`desktop/` using Electron or Tauri) providing system tray, always-on-top Ambient HUD window, global hardware Kill Switch hotkey, and local OS bridge lifecycle management.
- **V2 Expansion:** Enterprise SSO/SAML, compliance audit export bundles, automated installer & auto-updater.
- **Key Files:** `src/server/auth/*`, `src/server/billing/*`, `src/server/db/postgres.ts`, `desktop/*`.
- **Hardware:** Tier A/B (Desktop) + Tier C (Cloud SaaS).
- **Verification Gate:** Auth/RBAC isolation tests (cross-tenant access denied), Stripe webhook idempotency & quota enforcement tests, desktop tray + global kill-switch smoke test on Windows.

---

## 6. Immediate Next Steps & Approval Checklist

Before any code in `src/` or `package.json` is modified, please review this blueprint and confirm the 4 decisions below:

1. **Proceed with Phase 1?** Confirm starting Phase 1 (Dynamic Multi-Agent Core + Persistent Memory + 4-Mode Interface Switcher) directly on top of the current Tandem codebase.
2. **Primary Target Hardware for Development:** Will you develop/test primarily on **Tier A (Standard Windows CPU/Laptop + Cloud APIs)** or **Tier B (Local NVIDIA GPU workstation)**?
3. **Desktop Wrapper Preference (Phase 2/6):** Do you prefer **Electron** (fastest Node/Playwright/React integration, matches OpenMausBot core), **Tauri** (lightweight Rust shell), or **Browser-first + Local Node OS Bridge Daemon** initially?
4. **First Vertical Pack Priority (Phase 5):** Which turnkey pack should be built to production-ready status first—**Marketing & Social Video Studio**, **Autonomous Research Analyst**, **Trading Operations**, or **CRO Operations**?
