"""Optional Out-of-Process Tier B Voice & Full-Duplex Sidecar Contract."""

from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI(title="Tandem Voice Sidecar", version="0.1.0")


class TtsRequest(BaseModel):
    text: str
    voice_name: str = "default"


@app.get("/health")
def health():
    return {
        "status": "ok",
        "capabilities": ["tts_http_contract", "domain_asr_lexicon"],
    }


@app.post("/v1/tts")
def tts(req: TtsRequest):
    return {
        "mime_type": "audio/wav",
        "audio_base64": "",
        "note": f"Connect local permissive TTS or PersonaPlex weights for '{req.voice_name}'.",
    }
