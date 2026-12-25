import asyncio
import logging
import time
import uuid
from collections import OrderedDict
from datetime import datetime, timezone
from enum import Enum
from typing import Any

from pydantic import BaseModel, Field

from app.config import settings
from app.detector import detector
from app.vector_store import vector_store

logger = logging.getLogger("argusflow.worker")


class JobStatus(str, Enum):
    QUEUED = "queued"
    DETECTING = "detecting"
    INDEXED = "indexed"
    COMPLETED = "completed"
    FAILED = "failed"


class JobRecord(BaseModel):
    job_id: str
    job_type: str  # "event" | "frame"
    status: JobStatus = JobStatus.QUEUED
    camera_id: str
    zone: str
    severity: str
    event_type: str
    summary: str = ""
    metadata: dict[str, Any] = Field(default_factory=dict)
    created_at: str
    updated_at: str
    latency_ms: float | None = None
    error: str | None = None


class JobQueueManager:
    """In-process async queue + bounded in-memory job state store."""

    def __init__(self, max_size: int = 100, max_history: int = 500) -> None:
        self.queue: asyncio.Queue[str] = asyncio.Queue(maxsize=max_size)
        self.jobs: OrderedDict[str, JobRecord] = OrderedDict()
        # Temporary raw frame bytes held only while queued/processing
        self._frame_buffers: dict[str, bytes] = {}
        self.max_history = max_history
        self._worker_task: asyncio.Task | None = None
        self._running = False

    def _now_iso(self) -> str:
        return datetime.now(timezone.utc).isoformat()

    def _prune_history(self) -> None:
        while len(self.jobs) > self.max_history:
            old_id, _ = self.jobs.popitem(last=False)
            self._frame_buffers.pop(old_id, None)

    async def enqueue(
        self,
        job_type: str,
        camera_id: str,
        zone: str,
        severity: str,
        event_type: str,
        payload: dict[str, Any],
        frame_bytes: bytes | None = None,
    ) -> JobRecord:
        if self.queue.full():
            raise asyncio.QueueFull("Ingestion queue is at capacity. Retry shortly.")

        job_id = f"job_{uuid.uuid4().hex[:12]}"
        now = self._now_iso()
        record = JobRecord(
            job_id=job_id,
            job_type=job_type,
            status=JobStatus.QUEUED,
            camera_id=camera_id,
            zone=zone,
            severity=severity,
            event_type=event_type,
            metadata=payload,
            created_at=now,
            updated_at=now,
        )
        self.jobs[job_id] = record
        if frame_bytes is not None:
            self._frame_buffers[job_id] = frame_bytes

        self._prune_history()
        await self.queue.put(job_id)
        return record

    def get_job(self, job_id: str) -> JobRecord | None:
        return self.jobs.get(job_id)

    def list_jobs(self, limit: int = 50) -> list[JobRecord]:
        items = list(self.jobs.values())[::-1]
        return items[:limit]

    def get_metrics(self) -> dict[str, Any]:
        counts = {s.value: 0 for s in JobStatus}
        latencies: list[float] = []
        for job in self.jobs.values():
            counts[job.status.value] += 1
            if job.latency_ms is not None:
                latencies.append(job.latency_ms)

        avg_latency = round(sum(latencies) / len(latencies), 2) if latencies else 0.0
        return {
            "queue_depth": self.queue.qsize(),
            "total_jobs": len(self.jobs),
            "queued": counts[JobStatus.QUEUED.value],
            "processing": counts[JobStatus.DETECTING.value] + counts[JobStatus.INDEXED.value],
            "completed": counts[JobStatus.COMPLETED.value],
            "failed": counts[JobStatus.FAILED.value],
            "avg_latency_ms": avg_latency,
        }

    async def start(self) -> None:
        if self._worker_task is None or self._worker_task.done():
            self._running = True
            self._worker_task = asyncio.create_task(self._worker_loop(), name="argusflow-worker")
            logger.info("Async queue worker started.")

    async def stop(self) -> None:
        self._running = False
        if self._worker_task:
            self._worker_task.cancel()
            try:
                await self._worker_task
            except asyncio.CancelledError:
                pass
            logger.info("Async queue worker stopped.")

    async def _worker_loop(self) -> None:
        while self._running:
            try:
                job_id = await self.queue.get()
            except asyncio.CancelledError:
                break

            start_ts = time.perf_counter()
            record = self.jobs.get(job_id)
            if not record:
                self._frame_buffers.pop(job_id, None)
                self.queue.task_done()
                continue

            try:
                # Stage 1: Detecting (run sync CV/ML off the event loop via to_thread)
                record.status = JobStatus.DETECTING
                record.updated_at = self._now_iso()

                if record.job_type == "frame":
                    image_bytes = self._frame_buffers.pop(job_id, None)
                    if not image_bytes:
                        raise ValueError("Frame bytes missing from buffer.")
                    detection_result = await asyncio.to_thread(
                        detector.detect_from_bytes, image_bytes
                    )
                    record.metadata["detection"] = detection_result
                    summary_text = (
                        f"{record.severity.upper()} {record.event_type} at {record.camera_id} "
                        f"({record.zone}): {detection_result['summary']}"
                    )
                else:
                    details = record.metadata.get("details", "")
                    summary_text = (
                        f"{record.severity.upper()} {record.event_type} at {record.camera_id} "
                        f"({record.zone}). {details}".strip()
                    )

                record.summary = summary_text

                # Stage 2: Indexing into ChromaDB
                await asyncio.to_thread(
                    vector_store.index_event,
                    job_id=record.job_id,
                    summary_text=summary_text,
                    camera_id=record.camera_id,
                    zone=record.zone,
                    severity=record.severity,
                    event_type=record.event_type,
                    timestamp=record.created_at,
                    job_type=record.job_type,
                )
                record.status = JobStatus.INDEXED
                record.updated_at = self._now_iso()

                # Stage 3: Completed
                record.status = JobStatus.COMPLETED
                record.latency_ms = round((time.perf_counter() - start_ts) * 1000, 2)
                record.updated_at = self._now_iso()
            except Exception as exc:
                self._frame_buffers.pop(job_id, None)
                record.status = JobStatus.FAILED
                record.error = str(exc)
                record.latency_ms = round((time.perf_counter() - start_ts) * 1000, 2)
                record.updated_at = self._now_iso()
                logger.exception("Job %s failed: %s", job_id, exc)
            finally:
                self.queue.task_done()


queue_manager = JobQueueManager(
    max_size=settings.queue_max_size,
    max_history=settings.max_job_history,
)