# Tandem — spec

Tandem is an original face-to-face conversation platform: you talk out loud with an
AI persona in the browser, see them react and speak, and keep a transcript you can
share. It is modelled on the *capabilities* of the Nuance Labs research preview, not
on its code, brand, copy, or assets.

## 1. What the reference product does (REA findings, 2026-12-06)

Source: REA `capture_browser_scenario` (owned headless Chrome, no sign-in) and
`analyze_javascript_application` over the scripts served to every visitor.
Everything below is either **observed** (rendered page / network) or **inferred**
(string literals in shipped bundles). Nothing behind the human check or sign-in was
exercised.

| Area | Finding | Basis |
|---|---|---|
| Entry | The shared link redirects to `/unshared?c=<id>`: "this conversation wasn't shared", a "talk yourself" call to action, and "sign in to see it". | observed |
| Guest gate | `/try` offers a face-to-face video conversation with two personas, behind a Cloudflare Turnstile human check. Not bypassed. | observed |
| Routes | `/try`, `/conversations`, `/conversations/:id`, `/conversations/:id/live`, `/settings`, `/sign-in`, `/sign-up`, `/unshared` | inferred |
| Stack | Next.js (App Router, Turbopack), Tailwind, Clerk auth, PostHog analytics, LiveKit WebRTC with a server-side agent, Krisp noise filter, Persona age check | observed (network) + inferred |
| Call UI | AI disclosure, mic/camera toggles, device switching, mic level meter, live transcript with filters, "can't hear you" / weak connection / high latency notices, session countdown with "keep going", call-ended screen with sign-up upsell | inferred |
| Pre-call | Mic check that asks you to speak to a prompt, camera check, test sound, connection test | inferred |
| Lifecycle | Capacity queue ("waiting for a slot"), free-conversation limit, maintenance state, booking a later time, a help-assistant chat with diagnostics | inferred |
| Sharing | Conversations are private by default and can be shared by link | observed + inferred |

**Unknown:** the real-time model itself (server-side, proprietary), the live call
screen as rendered, and every authenticated API.

## 2. What Tandem builds

Same shape, different engine. The reference generates persona video on a GPU
cluster and ships it over WebRTC; Tandem renders the persona in the browser and
streams text, so it runs on one machine with no media server.

| Capability | Tandem |
|---|---|
| Personas | Two original personas (Mara, Idris) with their own voice, look, and manner |
| Green room | Camera preview, mic meter, device pickers, test sound, opt-in "let them see me" |
| Live call | Animated lip-synced face, continuous speech recognition, streamed replies spoken sentence by sentence, voice barge-in with echo rejection, typed fallback |
| Awareness | Mic mute, camera toggle, live captions, transcript panel, "can't hear you", connection-lost, session countdown with extend |
| After the call | Transcript page, history, rename, delete, share by link, "not shared" page |
| Brain | Claude (`claude-opus-5-5`, streaming, low effort) when credentials exist; a built-in scripted persona otherwise, so it works with zero setup. By setting: ChatGPT through OpenAI's API, or Cursor, Antigravity and anything else behind an OmniRoute gateway, all over the OpenAI chat protocol |
| Identity | Anonymous owner cookie. No accounts in this version |

Out of scope for v1: accounts, age verification, capacity queue, booking, server-rendered
video. `docs/SPEC.md §4` lists the upgrade path.

## 3. Architecture

```
Browser (React + Vite)                          Node server (Hono)
  green room ── getUserMedia                      /api/status, /api/ping
  call engine                                     /api/conversations  (CRUD, share)
    recognizer (Web Speech) ── text ───────────►  /api/conversations/:id/turns ─► brain
    call reducer (pure)        ◄── SSE deltas ──                                  ├ claude
    sentence chunker ─► speaker (speechSynthesis)                                 ├ chat (OpenAI, OmniRoute)
                                                                                  └ scripted
    mouth driver ─► <AvatarFace> (SVG, rAF)       node:sqlite  (conversations, messages)
```

- **One process, one port.** In dev the server mounts Vite as middleware; in
  production it serves `dist/`.
- **Pure core.** Call state machine, sentence chunking, echo detection, viseme
  timelines, SSE parsing, routing, rate limiting, and the repository are plain
  functions with unit tests. Browser APIs sit behind thin adapters.
- **Ownership.** An unguessable `tandem_owner` cookie (httpOnly, SameSite=Lax)
  owns conversations. Others can read a conversation only when it is shared.
  Unknown and unshared ids return the same response.
- **Camera frames** are sent only when the user opts in, one downscaled JPEG per
  turn, and are never stored.

## 4. Upgrade path

1. Server-side speech (streaming STT/TTS) for browsers without Web Speech.
2. LiveKit room + agent worker when the persona becomes server-rendered video.
3. Accounts (owner cookie becomes a user id), then quotas and capacity queueing.
