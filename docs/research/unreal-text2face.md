# aaryansachdeva/unreal-text2face

**License:** MIT for the code; the Express4D dataset carries separate terms if a
model is retrained. Not cloned in this workspace.
**Verdict:** code patterns are commercially safe; verify checkpoint and dataset
terms before shipping any weight.

## What it is

A Python/PyTorch sidecar that turns text plus stage directions into a stream of
Apple ARKit blendshape coefficients, consumed by Unreal Engine over LiveLink.

## What to reuse

1. **Sidecar, not in-process model.** Keep the GPU model resident in a small HTTP
   service and let the Node server call it. Tandem: `sidecars/avatar-engine/server.py`
   exposes `/health` and a blendshape endpoint; `src/server/avatars/sidecarClient.ts`
   probes it and degrades to the browser renderer when absent.
2. **Blendshape as the contract.** The renderer consumes named coefficients, not
   pixels, so the same stream drives SVG, canvas, or a 3D rig. Tandem:
   `src/shared/blendshapes.ts`.
3. **Emotion as data.** Stage direction maps to a small set of expression
   weights, which is testable without a GPU.

## What to avoid

- Do not bundle the dataset or weights in the repo; fetch them at install time
  under their own terms.
- Do not block the conversation on the sidecar. A missing sidecar must degrade,
  never fail the call.

## Where it landed

`sidecars/avatar-engine/`, `src/server/avatars/sidecarClient.ts`,
`src/shared/blendshapes.ts`, `src/client/components/AvatarRenderer.tsx`.
