"""Face detection (YuNet, MIT) and embeddings (SFace, Apache-2.0), both from OpenCV Zoo.

InsightFace's code is MIT, but its pretrained packs are for non-commercial research only,
so they are not the default in a commercial product. To use a licensed InsightFace model,
implement FaceEngine with it and return it from load().
"""
from __future__ import annotations
import threading
from typing import Protocol
import cv2
import numpy as np
from . import config


class FaceEngine(Protocol):
    name: str
    def analyse(self, bgr: np.ndarray) -> list[dict]: ...


class OpenCVEngine:
    name = "yunet-2023mar+sface-2021dec"

    def __init__(self) -> None:
        self._det = cv2.FaceDetectorYN.create(str(config.MODELS / "face_detection_yunet_2023mar.onnx"), "", (320, 320), config.FACE_MIN_CONFIDENCE, 0.3, 5000)
        self._rec = cv2.FaceRecognizerSF.create(str(config.MODELS / "face_recognition_sface_2021dec.onnx"), "")
        self._lock = threading.Lock()  # OpenCV networks hold per-call state

    def analyse(self, bgr: np.ndarray) -> list[dict]:
        h, w = bgr.shape[:2]
        scale = min(1.0, 1920 / max(h, w))
        if scale < 1:
            bgr = cv2.resize(bgr, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
        with self._lock:
            self._det.setInputSize((bgr.shape[1], bgr.shape[0]))
            _, found = self._det.detect(bgr)
            out = []
            for f in found if found is not None else []:
                if min(f[2], f[3]) < config.FACE_MIN_PIXELS:
                    continue  # too few pixels to tell people apart
                v = self._rec.feature(self._rec.alignCrop(bgr, f)).flatten()
                v = v / (np.linalg.norm(v) or 1)
                out.append({"box": [round(float(x) / scale, 1) for x in f[:4]], "confidence": round(float(f[14]), 3), "embedding": [round(float(x), 6) for x in v]})
        return out


def load() -> FaceEngine | None:
    try:
        return OpenCVEngine()
    except cv2.error:
        return None  # weights not downloaded: /faces answers 503
