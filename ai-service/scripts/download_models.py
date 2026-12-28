"""python scripts/download_models.py            face models (39 MB)
python scripts/download_models.py --search   also CLIP for search by description (about 150 MB)"""
import sys
from pathlib import Path
import httpx

ZOO = "https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models"
HF = "https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/main"
FILES = {
    "face_detection_yunet_2023mar.onnx": f"{ZOO}/face_detection_yunet/face_detection_yunet_2023mar.onnx",
    "face_recognition_sface_2021dec.onnx": f"{ZOO}/face_recognition_sface/face_recognition_sface_2021dec.onnx",
}
if "--search" in sys.argv:
    FILES |= {"clip_vision.onnx": f"{HF}/onnx/vision_model_quantized.onnx", "clip_text.onnx": f"{HF}/onnx/text_model_quantized.onnx", "clip_tokenizer.json": f"{HF}/tokenizer.json"}
out = Path(__file__).resolve().parent.parent / "models"
out.mkdir(exist_ok=True)
for name, url in FILES.items():
    if (out / name).exists():
        print("have", name)
        continue
    print("get ", name)
    tmp = out / (name + ".part")
    with httpx.stream("GET", url, follow_redirects=True, timeout=120) as r:
        r.raise_for_status()
        with tmp.open("wb") as f:
            for chunk in r.iter_bytes():
                f.write(chunk)
    tmp.rename(out / name)
