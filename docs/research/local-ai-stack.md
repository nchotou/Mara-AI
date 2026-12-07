# Local `C:\Users\nchot\AI_Stack`

**License:** mixed per subproject. `Hermes/hermes-agent` is MIT (verified);
`MissionControl/personaplex` carries Moshi/AudioCraft licenses; `OpenClaw` here
is an instance home, not source; `BrahmaEcho` is source-available.
**Verdict:** wrap as an external module over a documented interface. Do not merge
trees or copy files into `src/`.

## What is there

| Path | What it is | Use in Tandem |
|---|---|---|
| `OpenClaw/` | self-hosted gateway instance (config, workspaces, logs) | reference for channel binding shape only |
| `Hermes/hermes-agent/` | MIT agent with memory and skills | memory/skill patterns |
| `MissionControl/personaplex/` | Moshi full-duplex server | optional voice sidecar |
| `BrahmaEcho/` | Windows desktop assistant | UX ideas only |
| `OmniRoute/` | OpenAI-compatible model gateway | a `TANDEM_BRAIN=omniroute` route |
| `DeepSeekHarness/` | local model harness | not integrated |

## How it is wrapped

1. **Process boundary.** Every integration is an HTTP health probe plus a typed
   client: `src/server/avatars/sidecarClient.ts`, `src/server/voice/voiceEngine.ts`.
2. **Optional by construction.** A missing service degrades to a local fallback
   and the settings page reports which engine is active.
3. **No shared state.** Tandem never reads another project's database or config.
4. **Loopback only.** Sidecar URLs default to `127.0.0.1`; a remote URL must be
   explicit.

## What to avoid

- Importing Python packages from these trees into the Node build.
- Reading credentials out of `OpenClaw/` config.
- Assuming a sidecar exists: every call path must work without it.

## Where it landed

`src/server/avatars/sidecarClient.ts`, `src/server/voice/voiceEngine.ts`,
`sidecars/*/README.md`, `src/server/brain/providers.ts`.
