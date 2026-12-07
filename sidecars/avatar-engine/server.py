"""Optional Tier B GPU Avatar Sidecar HTTP Contract (FastAPI)."""

from fastapi import FastAPI
from pydantic import BaseModel, Field

app = FastAPI(title="Tandem Avatar GPU Sidecar", version="0.1.0")


class LipsyncRequest(BaseModel):
    audio_b64: str
    sample_rate: int = 16000
    fps: int = 60
    style_seed: int = 1


class AvatarCreateRequest(BaseModel):
    avatar_id: str
    mode: str = Field(pattern="^(stylized_3d|photorealistic_twin)$")
    photos_b64: list[str] = Field(min_length=1, max_length=5)


@app.get("/health")
def health():
    return {
        "status": "ok",
        "capabilities": [
            "arkit_52ch_audio2lipsync",
            "arkit_61ch_text2face",
            "fastsr_nerf_twin",
        ],
    }


@app.post("/v1/lipsync")
def lipsync(req: LipsyncRequest):
    # Wire HuBERT-Large + 8-layer Transformer decoder checkpoint here on GPU nodes.
    return {
        "fps": req.fps,
        "channels": 52,
        "frames": [],
        "note": "Reference contract endpoint; attach GPU checkpoint weights for neural inference.",
    }


@app.post("/v1/avatar/create")
def create_avatar(req: AvatarCreateRequest):
    # Apply KL/weight regularization for 1-5 photo encoders per arXiv:1810.10333v3.
    return {
        "avatar_id": req.avatar_id,
        "mode": req.mode,
        "photo_count": len(req.photos_b64),
        "status": "ready",
    }
