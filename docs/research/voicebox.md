# jamiepine/voicebox

**License:** MIT for the source. The official binaries bundle GPL-3.0
dependencies (`pedalboard`, `espeak-ng`, `piper_phonemize`). Not cloned in this
workspace.
**Verdict:** integrate out-of-process over HTTP/MCP only. Never bundle its
binaries in a proprietary installer.

## What it is

A local-first voice studio: zero-shot voice cloning, a multi-engine TTS router,
system-wide dictation, and an MCP voice server.

## What to reuse

1. **TTS behind a provider interface.** Tandem's `VoiceEngine` selects between a
   Voicebox sidecar, PersonaPlex, OpenAI TTS, and browser speech, and always
   returns a usable result (`src/server/voice/voiceEngine.ts`).
2. **Consent-gated cloning.** A voice profile stores `cloningConsent`; the
   schema rejects a profile without it (`src/server/schemas.ts`,
   `src/server/db.ts`).
3. **Domain vocabulary.** A per-profile word list improves recognition of names,
   tickers, and clinical terms.

## What to avoid

- Bundling GPL-3.0 binaries. Call the user's own installation over loopback.
- Cloning a voice without an attested consent record.
- Sending reference audio to a third party without saying so in the UI.

## Where it landed

`src/server/voice/voiceEngine.ts`, `src/server/voice/voiceRepo.ts`,
`sidecars/voice-engine/`.
