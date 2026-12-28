"""CLIP ViT-B/32 through ONNX Runtime: photos and sentences land in one vector space.

Optional. Needs the three files that scripts/download_models.py --search fetches.
"""
from __future__ import annotations
import cv2
import numpy as np
from . import config

MEAN = np.array([0.48145466, 0.4578275, 0.40821073], np.float32)
STD = np.array([0.26862954, 0.26130258, 0.27577711], np.float32)


class Clip:
    def __init__(self) -> None:
        import onnxruntime as ort
        from tokenizers import Tokenizer
        self._img = ort.InferenceSession(str(config.MODELS / "clip_vision.onnx"), providers=["CPUExecutionProvider"])
        self._txt = ort.InferenceSession(str(config.MODELS / "clip_text.onnx"), providers=["CPUExecutionProvider"])
        self._tok = Tokenizer.from_file(str(config.MODELS / "clip_tokenizer.json"))
        self._tok.enable_truncation(77)

    @staticmethod
    def _norm(v: np.ndarray) -> list[float]:
        v = v.flatten()
        return [round(float(x), 6) for x in v / (np.linalg.norm(v) or 1)]

    def image(self, bgr: np.ndarray) -> list[float]:
        h, w = bgr.shape[:2]
        s = 224 / min(h, w)
        im = cv2.resize(bgr, (max(224, round(w * s)), max(224, round(h * s))), interpolation=cv2.INTER_CUBIC)
        y, x = (im.shape[0] - 224) // 2, (im.shape[1] - 224) // 2
        rgb = cv2.cvtColor(im[y:y + 224, x:x + 224], cv2.COLOR_BGR2RGB).astype(np.float32) / 255
        return self._norm(self._img.run(["image_embeds"], {"pixel_values": ((rgb - MEAN) / STD).transpose(2, 0, 1)[None]})[0])

    def text(self, s: str) -> list[float]:
        ids = np.array([self._tok.encode(f"a photo of {s}").ids], np.int64)
        feed = {"input_ids": ids, "attention_mask": np.ones_like(ids)}
        names = {i.name for i in self._txt.get_inputs()}
        return self._norm(self._txt.run(["text_embeds"], {k: v for k, v in feed.items() if k in names})[0])


def load() -> Clip | None:
    try:
        return Clip()
    except Exception:
        return None
