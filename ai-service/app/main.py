import base64
import hmac
import cv2
import httpx
import numpy as np
from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile
from pydantic import BaseModel, Field
from . import config, faces, semantic


def auth(x_ai_token: str = Header("")) -> None:
    if not hmac.compare_digest(x_ai_token.encode(), config.TOKEN.encode()):
        raise HTTPException(401, "bad token")


app = FastAPI(title="PALZOO AI service", version="0.1.0", dependencies=[Depends(auth)])
face_engine = faces.load()
clip = semantic.load()


class Text(BaseModel):
    text: str = Field(min_length=1, max_length=300)


def read(file: UploadFile) -> np.ndarray:
    raw = file.file.read(config.MAX_BYTES + 1)
    if len(raw) > config.MAX_BYTES:
        raise HTTPException(413, "image too large")
    img = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR) if raw else None
    if img is None:
        raise HTTPException(422, "not a readable image")
    return img


@app.get("/status")
def status() -> dict:
    return {"face": face_engine is not None, "faceModel": face_engine.name if face_engine else None, "search": clip is not None, "caption": bool(config.GEMINI_API_KEY)}


@app.post("/faces")
def detect(file: UploadFile = File()) -> dict:
    if face_engine is None:
        raise HTTPException(503, "face models are not installed")
    return {"model": face_engine.name, "faces": face_engine.analyse(read(file))}


@app.post("/embed/image")
def embed_image(file: UploadFile = File()) -> dict:
    if clip is None:
        raise HTTPException(503, "search models are not installed")
    return {"embedding": clip.image(read(file))}


@app.post("/embed/text")
def embed_text(body: Text) -> dict:
    if clip is None:
        raise HTTPException(503, "search models are not installed")
    return {"embedding": clip.text(body.text)}


@app.post("/caption")
def caption(file: UploadFile = File()) -> dict:
    if not config.GEMINI_API_KEY:
        raise HTTPException(503, "GEMINI_API_KEY is not set")
    ok, jpg = cv2.imencode(".jpg", read(file))
    prompt = "Write one warm, factual caption for this event photo, at most 14 words. Do not name anyone or guess age, religion, relationships or feelings."
    body = {"contents": [{"parts": [{"text": prompt}, {"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(jpg.tobytes()).decode()}}]}]}
    try:
        r = httpx.post(f"https://generativelanguage.googleapis.com/v1beta/models/{config.GEMINI_MODEL}:generateContent", headers={"x-goog-api-key": config.GEMINI_API_KEY}, json=body, timeout=40)
        r.raise_for_status()
        return {"caption": r.json()["candidates"][0]["content"]["parts"][0]["text"].strip()[:300]}
    except (httpx.HTTPError, KeyError, IndexError) as e:
        raise HTTPException(502, "caption provider failed") from e
