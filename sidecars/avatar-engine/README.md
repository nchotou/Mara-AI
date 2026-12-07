# Tier B GPU Avatar Sidecar Contract

Optional Python FastAPI sidecar for GPU workstations (8–24 GB VRAM) providing:
- **60 fps 52-channel ARKit blendshape audio-to-lipsync** (inspired by `aaryansachdeva/unreal-audio2lipsync`, MIT)
- **Text/emotion stage-direction blendshapes** (inspired by `aaryansachdeva/unreal-text2face`, MIT)
- **Consumer-device FastSR-NeRF / LivePortrait photorealistic rendering** (grounded in WACV 2024 `FastSR-NeRF` + CVPR 2024 *Probabilistic Speech-Driven 3D Facial Motion Synthesis*)
- **1–5 photo identity regularization** (preventing overfitting/memorization per `1810.10333v3`)

## Run Locally (Optional)

```powershell
pip install fastapi uvicorn pydantic
uvicorn server:app --host 127.0.0.1 --port 8765
```

Then set in `.env`:

```env
TANDEM_AVATAR_SIDECAR_URL=http://127.0.0.1:8765
```

Without this sidecar running, Tandem automatically uses its zero-setup **Browser Local 60fps** engine (`stylized_3d` and `photorealistic_twin` Canvas blendshape renderers).
