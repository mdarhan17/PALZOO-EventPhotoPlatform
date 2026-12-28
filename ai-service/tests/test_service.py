import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient
from skimage import data
from app import main

c = TestClient(main.app, headers={"x-ai-token": main.config.TOKEN})
face = pytest.mark.skipif(main.face_engine is None, reason="face models not downloaded")


def send(img, path="/faces"):
    return c.post(path, files={"file": ("a.jpg", cv2.imencode(".jpg", img)[1].tobytes())})


def portrait():
    return cv2.cvtColor(data.astronaut(), cv2.COLOR_RGB2BGR)  # bundled with scikit-image


def test_needs_token():
    assert TestClient(main.app).get("/status").status_code == 401


def test_rejects_non_images():
    assert c.post("/faces", files={"file": ("a.jpg", b"hello")}).status_code in (422, 503)


@face
def test_no_face_means_no_result():
    assert send(np.full((400, 400, 3), 120, np.uint8)).json()["faces"] == []


@face
def test_same_person_matches_and_others_do_not():
    a = np.array(send(portrait()).json()["faces"][0]["embedding"])
    changed = cv2.GaussianBlur(cv2.convertScaleAbs(cv2.flip(portrait()[:300, 150:420], 1), alpha=0.7, beta=10), (5, 5), 0)
    assert a @ np.array(send(changed).json()["faces"][0]["embedding"]) > 0.6
    seen = 0
    for g in data.lfw_subset()[:100]:  # 25x25 thumbnails of other people
        im = cv2.copyMakeBorder(cv2.resize((g * 255).astype("uint8"), (200, 200), interpolation=cv2.INTER_CUBIC), 60, 60, 60, 60, cv2.BORDER_REPLICATE)
        for f in send(cv2.cvtColor(im, cv2.COLOR_GRAY2BGR)).json()["faces"]:
            seen += 1
            assert a @ np.array(f["embedding"]) < 0.4
    assert seen > 50


@pytest.mark.skipif(main.clip is not None, reason="search models present")
def test_missing_models_are_reported_not_faked():
    assert c.post("/embed/text", json={"text": "stage"}).status_code == 503
