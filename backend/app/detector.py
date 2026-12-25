import logging
from typing import Any

import cv2
import numpy as np

from app.config import settings

logger = logging.getLogger("argusflow.detector")


class ObjectDetector:
    """Lazy-loaded OpenCV + YOLOv8n detector with a lightweight cloud fallback."""

    def __init__(self, model_name: str = "yolov8n.pt") -> None:
        self.model_name = model_name
        self._model = None

    def _load_model(self) -> None:
        if self._model is not None or settings.cloud_mode:
            return
        try:
            from ultralytics import YOLO

            logger.info("Loading YOLO model: %s", self.model_name)
            self._model = YOLO(self.model_name)
        except Exception as exc:
            logger.warning("Failed to load YOLO model (%s). Using fallback mode.", exc)
            self._model = None

    def detect_from_bytes(self, image_bytes: bytes, conf_threshold: float = 0.25) -> dict[str, Any]:
        """Decode image bytes with OpenCV and run YOLOv8n detection (or lightweight fallback)."""
        np_arr = np.frombuffer(image_bytes, dtype=np.uint8)
        frame = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
        if frame is None:
            raise ValueError("Invalid image data. Could not decode frame.")

        height, width = frame.shape[:2]

        # Lightweight fallback when CLOUD_MODE=true or ultralytics is not installed
        if settings.cloud_mode:
            return {
                "engine": "cloud_fallback",
                "frame_size": {"width": width, "height": height},
                "detections": [],
                "summary": f"Frame ingested ({width}x{height}) in lightweight cloud mode.",
            }

        self._load_model()
        if self._model is None:
            return {
                "engine": "fallback_no_model",
                "frame_size": {"width": width, "height": height},
                "detections": [],
                "summary": f"Frame decoded ({width}x{height}); YOLOv8n unavailable locally.",
            }

        results = self._model.predict(source=frame, conf=conf_threshold, verbose=False)
        detections: list[dict[str, Any]] = []
        counts: dict[str, int] = {}

        for result in results:
            names = result.names
            for box in result.boxes:
                cls_id = int(box.cls[0])
                label = names.get(cls_id, str(cls_id))
                confidence = round(float(box.conf[0]), 3)
                x1, y1, x2, y2 = [round(float(v), 1) for v in box.xyxy[0].tolist()]
                detections.append(
                    {
                        "label": label,
                        "confidence": confidence,
                        "bbox": [x1, y1, x2, y2],
                    }
                )
                counts[label] = counts.get(label, 0) + 1

        if counts:
            parts = [f"{cnt} {lbl}" for lbl, cnt in sorted(counts.items())]
            summary = f"Detected {', '.join(parts)} in {width}x{height} frame."
        else:
            summary = f"No objects detected above {conf_threshold} confidence in {width}x{height} frame."

        return {
            "engine": self.model_name,
            "frame_size": {"width": width, "height": height},
            "detections": detections,
            "summary": summary,
        }


detector = ObjectDetector()