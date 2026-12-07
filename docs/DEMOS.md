# Demo scripts

One script per milestone. Each is runnable on a Tier A laptop with no GPU and no
provider key (the scripted brain answers), and each states what the viewer must
see for the milestone to count as demoed. Routes are the real ones in
`src/client/lib/routes.ts`.

Common setup:

```bash
npm install
npm run dev
```

Open `http://localhost:5180` in Chrome or Edge. Reset state by deleting
`data/tandem.db*` while the server is stopped.

## Milestone 1 — MVP: agent, chat, voice, one channel, one tool, audit

1. Open `/wizard`. Pick "Talk to my customers". Name the agent, pick a voice and
   a look, leave autonomy at "Suggest". Finish.
2. Land on `/agents`; the new agent is listed with its tier and channel count.
3. Open `/` and start a call. Speak one sentence, then type one. Both appear in
   the transcript; the reply is spoken sentence by sentence.
4. Interrupt mid-reply by speaking over it. The transcript shows the reply
   truncated and marked cut off.
5. Open `/channels`, create a Telegram binding, copy the webhook path and
   secret. Send the webhook a message with the secret header.
6. Ask the agent to read `https://example.com`. A Tier 0 tool runs and the
   result appears in the reply.
7. Ask it to publish something. A Tier 2 approval card appears; nothing is sent
   until Approve is pressed.
8. Open `/settings` → diagnostics and `/api/tools/audit/verify`.

**Pass:** the call answers by voice, the interruption is recorded honestly, the
Tier 2 action is pending until approved, and the audit chain verifies.

## Milestone 2 — Avatar and voice studio, more channels, phone calling

1. Open `/agents`, edit an agent, upload 1–5 photos, choose "stylized" then
   "photorealistic". The consent checkbox is required; unticking it blocks save.
2. The avatar renders and its mouth follows the spoken reply.
3. Open `/settings` → voice. Create a profile with a reference clip and consent.
   Without consent the request is rejected.
4. Add Slack and Discord bindings on `/channels`; send one message to each.
5. Point a Twilio number at the voice webhook and call it. The agent answers
   with speech and gathers the caller's speech.

**Pass:** both avatar modes render, consent is enforced on avatar and voice, and
the phone call returns TwiML that speaks and gathers.

## Milestone 3 — Desktop companion and permission tiers

1. Launch the desktop shell (`desktop/`, or `launch-tandem.cmd`).
2. From the HUD, ask the agent to open Notepad. Tier 1 runs and Notepad opens.
3. Ask it to open a non-allow-listed app. The request is rejected.
4. Ask it to save a draft. The file appears under
   `data/agent-workspaces/<owner>/` and nowhere else.
5. Press the kill switch while a browser read is in flight. The run is marked
   aborted and further executions are blocked until reset.

**Pass:** only allow-listed apps launch, drafts stay in the workspace, and the
kill switch aborts and latches.

## Milestone 4 — Business packs, billing, marketplace

1. Open `/packs`. Install "Trading Operations". Two agents and a starter skill
   appear.
2. Run a mission with a paper order. It passes risk checks; a live order is
   blocked by paper mode.
3. Install "CRO Operations". Paste text containing an SSN and an MRN; the
   outbound prompt shows `[REDACTED_PHI]`.
4. Promote a completed run to a skill; it appears on `/skills` and matches its
   trigger phrase on the next turn.
5. Open `/billing`. Usage events are listed and the plan quota is shown.

**Pass:** packs install with agents and skills, paper mode blocks live orders,
PHI is redacted, and usage is metered.

## Milestone 5 — Safety red team

```bash
npx vitest run src/server/redteam.test.ts src/server/tools.test.ts
```

Walk the viewer through the nine red-team cases: tier escalation on every
channel, directive smuggling, SSRF and traversal payloads, cross-tenant
approval, kill-switch abort, PHI redaction, trading breakers, and consent
rejection.

**Pass:** all tests green, and each case maps to a row in
`docs/THREAT_MODEL.md` §4–5.

## Milestone 6 — Install and onboarding

1. Fresh clone, `npm install`, `npm run dev`. No key required.
2. `/wizard` completes in under five minutes with no jargon.
3. `npm run build && npm start` serves the production bundle on the same port.
4. `curl http://localhost:5180/api/status` returns the brain, avatar, and voice
   status.

**Pass:** a non-technical user reaches a working call without editing a file,
and the production build serves the same routes.
