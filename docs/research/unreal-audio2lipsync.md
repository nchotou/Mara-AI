# aaryansachdeva/unreal-audio2lipsync

**License:** MIT for the code; the Hugging Face `best.pt` checkpoint has its own
terms. Not cloned in this workspace.
**Verdict:** safe to integrate out-of-process; verify checkpoint terms.

## What it is

A HuBERT-Large plus 8-layer Transformer model that maps mono 16 kHz audio to
52-channel ARKit blendshapes at 60 fps.

## What to reuse

1. **Audio in, coefficients out.** The lip-sync contract is audio plus a
   timestamp, returning a frame-indexed blendshape track. Tandem's browser
   renderer already consumes a viseme timeline (`src/shared/visemes.ts`); the
   sidecar upgrades the same timeline to neural coefficients without changing
   the call engine.
2. **Fixed frame rate, explicit timestamps.** 60 fps with monotonic timestamps
   makes the renderer deterministic and testable.
3. **Graceful degradation.** If the sidecar is down, fall back to the rule-based
   viseme track so the avatar still moves.

## What to avoid

- Do not run inference on the request thread of the main server.
- Do not ship the checkpoint in the repository or installer.
- Do not let a failed lip-sync request surface as a failed conversation turn.

## Where it landed

`sidecars/avatar-engine/server.py`, `src/shared/visemes.ts`,
`src/client/components/AvatarFace.tsx`.
