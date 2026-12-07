# titechprabhasolutions/Brahma-Echo

**License:** custom source-available license with explicit trademark
restrictions. Local copy at `C:\Users\nchot\AI_Stack\BrahmaEcho` has no license
file at its root.
**Verdict:** clean-room inspiration only. No code, copy, or asset reuse.

## What it is

A Windows-first desktop assistant with a Python core, WebSocket transport, mDNS
pairing ("Brahma Connect"), screen-aware context capture, and document
generation workflows.

## What to reuse (as ideas, not code)

1. **Local companion pairing.** A desktop daemon that pairs with the cloud
   console over a short-lived token, then keeps a persistent channel. Tandem's
   `desktop/` shell loads the local server and the OS bridge stays loopback-only.
2. **Screen-aware context.** Capture is opt-in, downscaled, and never stored —
   the same rule Tandem applies to camera frames.
3. **Document workflows as templates.** A named workflow with typed inputs beats
   free-form prompting for non-technical users; this is the shape of the pack
   catalog (`src/server/packs/catalog.ts`).

## What to avoid

- Any direct code reuse: the license forbids it and the trademark terms are
  explicit.
- Unbounded screen capture. Tandem captures one frame per turn, only with
  consent.
- A desktop daemon that listens on a public interface. Loopback only.

## Where it landed

`desktop/`, `src/server/workers/osBridge.ts`, `src/server/packs/catalog.ts`.
