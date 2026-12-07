# milind-soni/OpenMausBot

**License:** dual-tier — Apache-2.0 for the core, a separate restricted license
for `/enterprise`. Not cloned in this workspace; verify at the pinned commit.
**Verdict:** core patterns only. Never take anything from `/enterprise`.

## What it is

An Electron desktop app that presents a local-first "team of agents" chat, with
a bring-your-own-agent adapter and a sandboxed command/file execution harness.

## What to reuse

1. **Supervisor → worker delegation.** A mission is decomposed into steps, each
   step is assigned to an agent, and the run is recorded as an ordered list with
   status. Tandem: `OrchestrationRun` / `OrchestrationStep` in
   `src/shared/types.ts`, produced by `runMission` in
   `src/server/orchestrator/orchestrator.ts`.
2. **Adapter abstraction for agent backends.** The brain is an interface
   (`src/server/brain/types.ts`) with Claude, OpenAI-compatible, and scripted
   implementations, so a new provider is a new adapter, not a core change.
3. **Execution harness with an explicit boundary.** Tools are declared with a
   schema, a tier, and a summary; execution goes through one gate. Tandem:
   `src/server/tools/registry.ts` + `src/server/tools/executor.ts`.
4. **Desktop shell as a thin client.** The Electron shell in `desktop/` only
   loads the local server and owns window/tray behaviour; it holds no agent
   logic.

## What to avoid

- The `/enterprise` tree is off-limits.
- Do not adopt an unrestricted command runner. Tandem's OS bridge exposes six
  allow-listed apps and a draft-folder writer, nothing else.
- Do not let the UI hold provider keys. Keys stay in the server environment.

## Where it landed

`src/server/orchestrator/`, `src/server/brain/`, `src/server/tools/`,
`desktop/main.cjs`.
