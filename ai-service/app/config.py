import os
from pathlib import Path

MODELS = Path(os.getenv("MODEL_DIR", Path(__file__).resolve().parent.parent / "models"))
TOKEN = os.getenv("AI_SERVICE_TOKEN", "dev-ai-token")
FACE_MIN_CONFIDENCE = float(os.getenv("FACE_MIN_CONFIDENCE", "0.75"))
FACE_MIN_PIXELS = int(os.getenv("FACE_MIN_PIXELS", "28"))
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-flash-latest")
MAX_BYTES = 20_000_000
