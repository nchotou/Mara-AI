# FatihMakes/Mark-LVIII

**License:** CC BY-NC 4.0 — non-commercial. Local variant at
`C:\Users\nchot\Mark-XL` has no license file at its root.
**Verdict:** zero code reuse. Clean-room UX inspiration only.

## What it is

A PyQt desktop assistant with a JARVIS-style ambient overlay, live screen
parsing, voice control, and app/browser automation.

## What to reuse (as UX ideas only)

1. **Ambient HUD.** A compact, always-available surface that shows state and the
   pending approval without taking the screen. Tandem:
   `src/client/call/ui/AmbientHudView.tsx`.
2. **One-tap approval in the overlay.** The destructive action is one click away
   from where the user already is. Tandem: `ApprovalCard.tsx` plus
   `KillSwitchButton.tsx`.
3. **Voice-first control with a visible transcript.** Spoken commands are echoed
   as text so the user can see what was understood.

## What to avoid

- All code: the non-commercial license is incompatible with a monetized
  platform.
- Always-on screen parsing. Tandem captures only on an explicit turn.
- A HUD that can approve Tier 3 actions without a second factor.

## Where it landed

`src/client/call/ui/AmbientHudView.tsx`, `ApprovalCard.tsx`,
`KillSwitchButton.tsx`, `CommandCenterView.tsx`.
