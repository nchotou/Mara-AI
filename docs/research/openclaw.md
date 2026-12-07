# openclaw/openclaw

**License:** MIT per project documentation. The local `C:\Users\nchot\AI_Stack\OpenClaw`
is a self-hosted *instance* (config, credentials, agent workspaces, sessions,
logs), not the source tree, so the license file could not be read here.
**Verdict:** reuse the architecture as a pattern; do not vendor code until the
`LICENSE` at the pinned commit is checked.

## What it is

A self-hosted agent gateway: one process owns channel adapters (WhatsApp,
Telegram, Discord, Slack), routes inbound messages to agent workspaces, and
executes skills inside a sandbox with an approval model.

## What to reuse

1. **One gateway, many channels.** Normalize every inbound message to a single
   envelope before it reaches the agent. In Tandem this is
   `src/server/channels/channelGateway.ts`: `processInbound` takes
   `{ ownerId, binding, senderHandle, text, mode }` and always produces the same
   `ChannelInboundResult`, whether the source is Telegram, Slack, or a Twilio
   voice call.
2. **Binding-scoped permissions.** A channel binding carries its own agent and
   its own `allowRemoteTools` flag. Remote chat is chat-only unless the owner
   turns tools on (`src/server/channels/channelsRepo.ts`).
3. **Remote stop.** A `/stop` message from any bound channel is a first-class
   kill path, not a chat message (`REMOTE_STOP_COMMAND` in the gateway).
4. **Per-agent workspace directories.** Each owner gets an isolated folder; the
   OS bridge refuses to escape it (`src/server/workers/osBridge.ts`).

## What to avoid

- Do not copy the instance's credential layout. Tandem keeps secrets in the
  environment and never in prompts or logs.
- Do not inherit a "shell by default" skill surface. Tandem's registry has no
  shell tool; apps are an explicit allow-list.
- Do not let a channel binding imply autonomy. Tier 2/3 actions still require
  out-of-band approval regardless of channel.

## Where it landed

`src/server/channels/`, `src/server/tools/policyEngine.ts`,
`src/server/workers/osBridge.ts`, `src/server/tools/killSwitch.ts`.
