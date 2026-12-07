# Naunce Lab papers → features

24 PDFs in `C:\Users\nchot\OneDrive\Desktop\Naunce Lab`. They are cited, never
copied. Each row maps a paper to a concrete, shippable feature and says whether
that feature is implemented, partial, or reference-only.

| # | Paper (short) | Concrete feature | Status |
|---|---|---|---|
| 1 | Probabilistic speech-driven 3D facial motion (CVPR 2024) | Multiple plausible mouth/cheek motions per phoneme, sampled per sentence so the face is not robotic | Partial — `src/shared/blendshapes.ts` varies expression weights; full probabilistic sampler is sidecar work |
| 2 | FastSR-NeRF (WACV 2024) | Low-res neural render plus super-resolution for a photoreal twin on consumer GPUs | Reference — sidecar contract only |
| 3 | Visatronic: video-text-to-speech | One decoder producing audio and lip motion from the same latent | Reference — informs the sidecar contract |
| 4 | AMUSE multi-speaker benchmark | Attribute speech to the right speaker in a multi-party call | Reference — V2 |
| 5 | Audio-visual speech codecs | Re-synthesize speech using lip cues in a noisy room | Reference — V2 |
| 6 | Defending multimodal fusion (CVPR 2021) | Never authorize Tier 2/3 from one modality; require out-of-band confirmation | Implemented — `policyEngine.ts` sets `requiresOutOfBandConfirm` for Tier 2/3 |
| 7 | Novel-view acoustic synthesis | Room-aware spatial audio for the avatar | Reference — V2 |
| 8 | Telling left from right (CVPR 2020) | Spatial grounding of who is speaking | Reference — V2 |
| 9 | Camera pose with active audio sensing | Reliability gating between audio and video streams | Reference — V2 |
| 10 | Text is all you need (ASR personalization) | Custom names and jargon recognized correctly | Partial — `domain_vocab_json` on voice profiles |
| 11 | Zero-shot ASR domain adaptation | Generate domain text plus TTS to adapt recognition for tickers and clinical terms | Partial — vocabulary list only |
| 12 | Hypernetworks for atypical speech | Inclusive recognition for accented or atypical speech | Reference — V2 |
| 13 | Permutation-based causal inference | Causal hypothesis tool for the research pack | Reference — V2 |
| 14 | Equivalence classes of causal DAGs | Validate a causal graph before acting on it | Reference — V2 |
| 15 | ABCD-Strategy | Budgeted experiment design for marketing A/B and trial design | Reference — V2 |
| 16 | SARS-CoV-2 causal networks | CRO reference workflow | Reference only |
| 17 | Memorization in overparameterized autoencoders | Guardrail: a 1–5 photo encoder memorizes; regularize and never claim identity verification | Implemented as a design rule — consent gate plus "AI-generated" marking |
| 18 | Unbalanced optimal transport GAN | CRO bio-analytics reference | Reference only |
| 19 | Uncoupled autoencoders | Cross-modal latent alignment reference | Reference only |
| 20 | Optimal transport for lineage tracing | CRO cellular analytics reference | Reference only |
| 21 | ImageAEOT lineage prediction | CRO imaging reference | Reference only |
| 22 | Single-cell imaging/sequencing translation | CRO multi-omics reference | Reference only |
| 23 | Mol2Image | Drug-discovery visualization reference | Reference only |
| 24 | Perturb-seq E3-ligase screen | CRO domain context | Reference only |

## Reading of the corpus

The corpus splits cleanly: papers 1–12 are embodiment and voice, 13–16 are causal
analytics for the research/CRO packs, 17 is a safety guardrail for photo-based
avatars, and 18–24 are domain references that do not belong in the core product.
Only 6, 10, 11, and 17 have shipped code; the rest are documented contracts so a
later GPU sidecar can implement them without changing the product surface.
