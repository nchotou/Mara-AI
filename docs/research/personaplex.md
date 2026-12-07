# NVIDIA/personaplex

**License:** MIT for the code; weights under the NVIDIA Open Model License,
which permits commercial use under NVIDIA's terms. Local copy at
`C:\Users\nchot\AI_Stack\MissionControl\personaplex` includes
`moshi/LICENSE.moshi` and `moshi/LICENSE.audiocraft`.
**Verdict:** safe to integrate with the model terms honoured; keep it
out-of-process.

## What it is

A full-duplex speech-to-speech system built on Moshi: it listens and speaks at
the same time, conditions on a text persona and an audio voice, and handles
natural interruption without a turn boundary.

## What to reuse

1. **Full-duplex as an optional engine.** Tandem's `VoiceEngine` reports
   `fullDuplexReady` from a health probe and falls back to turn-based speech when
   the sidecar is absent (`src/server/voice/voiceEngine.ts`).
2. **Persona conditioning.** Text persona plus voice reference is the same pair
   Tandem already stores per agent (`agents.system_prompt`, `voice_profiles`).
3. **Interruption as a first-class event.** Tandem's call engine already trims
   the transcript to what was heard (`heardText`), which is the client-side half
   of barge-in.

## What to avoid

- Do not bundle weights in the repo; fetch under the model license.
- Do not make full-duplex mandatory: it needs a GPU and a persistent process.
- Do not let the audio path bypass the policy engine. Spoken commands still go
  through the same tool gate.

## Where it landed

`src/server/voice/voiceEngine.ts`, `sidecars/voice-engine/`,
`src/client/call/engine.ts`.
