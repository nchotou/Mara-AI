# aaryansachdeva/unclaw-cli

**License:** not verified — repository not cloned in this workspace.
**Verdict:** pattern/protocol extraction only; do not vendor until the `LICENSE`
file is read at the pinned commit.

## What it is

A CLI that routes a coding/task agent's output into a live visual avatar
companion, so the agent is "embodied" rather than text-only.

## What to reuse

1. **One brain, several embodiments.** The same agent session is rendered by
   different surfaces without forking state. Tandem: `InterfaceSwitcher` and the
   four views (`CallScreen`, `AmbientHudView`, `CommandCenterView`,
   `GuidedCallView`) all read the same call engine state.
2. **Command routing as an explicit verb.** A short command (`/unclaw`) switches
   embodiment. Tandem keeps the equivalent as a UI switch plus route
   (`src/client/lib/routes.ts`), so it is linkable and testable.
3. **Onboarding as a script.** Avatar setup is a sequence of small steps with a
   visible result at each one, not a settings form.

## What to avoid

- Do not make the CLI the only entry point. The primary surface here is the web
  console; the CLI/desktop are clients.
- Do not couple embodiment to a specific model provider.

## Where it landed

`src/client/components/InterfaceSwitcher.tsx`,
`src/client/call/ui/*`, `src/client/pages/GuidedWizardPage.tsx`.
