# Tier B Voice & Full-Duplex Sidecar Contract

Optional out-of-process Python FastAPI sidecar for:
1. **Zero-Shot Voice Cloning & Multi-Engine TTS** (inspired by `jamiepine/voicebox`).  
   > **License Boundary:** Do NOT bundle GPL-3.0 audio/phonemizer dependencies (`pedalboard`, `espeak-ng`, `piper_phonemize`) inside proprietary Tandem installers. Run Voicebox strictly as a separate user-managed local service over HTTP/MCP or use Apache-2.0/MIT engines.
2. **Full-Duplex Speech-to-Speech** (inspired by `NVIDIA/personaplex`, MIT code + NVIDIA Open Model License).
3. **Zero-Shot Domain ASR Adaptation** (grounded in arXiv `2303.14885` & `2309.10707` for CRO, trading, and marketing jargon).

## Run Locally (Optional)

```powershell
pip install fastapi uvicorn pydantic
uvicorn server:app --host 127.0.0.1 --port 8766
```

Set in `.env`:

```env
TANDEM_VOICEBOX_URL=http://127.0.0.1:8766
TANDEM_PERSONAPLEX_URL=http://127.0.0.1:8766
```
