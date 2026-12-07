# nousresearch/hermes-agent

**License:** MIT — verified locally, `C:\Users\nchot\AI_Stack\Hermes\hermes-agent\LICENSE`
reads "MIT License / Copyright (c) 2025 Nous Research".
**Verdict:** safe to reuse patterns; still re-implement rather than copy so the
code matches Tandem's types and tests.

## What it is

A self-hosted autonomous agent with a tool-calling loop, persistent memory
across sessions, and a skill library that grows from completed work.

## What to reuse

1. **Memory as retrieval, not a transcript.** Store discrete facts with a kind,
   an importance score, and a source conversation; retrieve only what is
   relevant to the current turn. Tandem: `src/server/memoryRepo.ts`, injected
   through `formatAgentContext` in `src/server/brain/prompt.ts`.
2. **Skills as versioned procedures.** A skill has a name, a trigger phrase,
   instructions, and a required autonomy tier. It is matched per turn and
   injected as context, never executed blindly. Tandem: `src/server/skillsRepo.ts`.
3. **Promotion after success.** A completed orchestration run can be promoted to
   a reusable skill (`promoteRunToSkill` in `src/server/orchestrator/orchestrator.ts`),
   which is the self-improvement loop without letting the model rewrite its own
   permissions.
4. **Bounded history.** Keep a sliding window (`LIMITS.historyTurns`) and let
   memory carry the long tail.

## What to avoid

- Do not let a learned skill raise its own tier. `requiredTier` is data the
   policy engine reads; the model cannot edit it.
- Do not store raw credentials or full transcripts in memory. Tandem stores
   short summaries and redacts secret-shaped keys in the audit log.

## Where it landed

`src/server/memoryRepo.ts`, `src/server/skillsRepo.ts`,
`src/server/orchestrator/orchestrator.ts`, `src/server/brain/prompt.ts`.
