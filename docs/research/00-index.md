# Research notes — index

One note per source studied for Persona Agents (Tandem). Each note records what to
reuse, what to avoid, the license position, and where the pattern landed in this
codebase. Notes are dated 2026-12-07.

**Rule applied throughout:** integrate through an adapter or re-implement the
pattern clean-room. No third-party source is copied into `src/`. Where a license
could not be verified from a local checkout, the note says so and the verdict is
"do not vendor until verified".

| # | Source | License position | Verdict | Note |
|---|---|---|---|---|
| 1 | openclaw/openclaw | MIT (per project docs; source not in this workspace) | Pattern only | [openclaw.md](openclaw.md) |
| 2 | nousresearch/hermes-agent | MIT — verified locally at `AI_Stack/Hermes/hermes-agent/LICENSE` | Safe to reuse patterns | [hermes-agent.md](hermes-agent.md) |
| 3 | milind-soni/OpenMausBot | Apache-2.0 core, restricted `/enterprise` | Core patterns only | [openmausbot.md](openmausbot.md) |
| 4 | aaryansachdeva/unclaw-cli | Not verified locally | Pattern only | [unclaw-cli.md](unclaw-cli.md) |
| 5 | aaryansachdeva/unreal-text2face | MIT code, dataset terms separate | Safe code, verify weights | [unreal-text2face.md](unreal-text2face.md) |
| 6 | aaryansachdeva/unreal-audio2lipsync | MIT code, checkpoint terms separate | Safe code, verify weights | [unreal-audio2lipsync.md](unreal-audio2lipsync.md) |
| 7 | titechprabhasolutions/Brahma-Echo | Custom source-available + trademark terms | Clean-room only | [brahma-echo.md](brahma-echo.md) |
| 8 | FatihMakes/Mark-LVIII | CC BY-NC 4.0 | Clean-room only | [mark-lviii.md](mark-lviii.md) |
| 9 | NVIDIA/personaplex | MIT code + NVIDIA Open Model License weights | Safe with model terms | [personaplex.md](personaplex.md) |
| 10 | jamiepine/voicebox | MIT source; binaries bundle GPL-3.0 deps | Out-of-process only | [voicebox.md](voicebox.md) |
| 11 | Local `C:\Users\nchot\AI_Stack` | Mixed, per-subproject | Wrap, do not merge | [local-ai-stack.md](local-ai-stack.md) |
| 12 | Local `Naunce Lab` papers (24 PDFs) | Academic papers, cite only | Feature mapping | [papers-to-features.md](papers-to-features.md) |

## Verification status

- **Verified locally:** Hermes (MIT text read), personaplex (Moshi license files
  present under `AI_Stack/MissionControl/personaplex/moshi/`), Brahma-Echo and
  Mark-XL (structure inspected; no license file at root), AI_Stack layout.
- **Not in this workspace:** openclaw source (only a self-hosted instance home is
  present), OpenMausBot, unclaw-cli, unreal-text2face, unreal-audio2lipsync,
  voicebox. Their notes rely on public project metadata and the license matrix in
  `docs/ARCHITECTURE_UPGRADE_PLAN.md`; re-verify the `LICENSE` file at the pinned
  commit before any code is vendored.
