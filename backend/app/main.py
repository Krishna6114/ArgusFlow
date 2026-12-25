import asyncio
import logging
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from app.auth import verify_api_key
from app.config import settings
from app.queue_worker import JobRecord, queue_manager
from app.vector_store import vector_store
from app.reasoner import IncidentBrief, generate_incident_brief

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    await queue_manager.start()
    yield
    await queue_manager.stop()


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class EventIngestRequest(BaseModel):
    camera_id: str = Field(..., examples=["cam_gate_01"])
    zone: str = Field(..., examples=["north_perimeter"])
    severity: str = Field(..., pattern="^(low|medium|high|critical)$", examples=["high"])
    event_type: str = Field(..., examples=["unauthorized_entry"])
    confidence: float = Field(default=0.9, ge=0.0, le=1.0)
    details: str = Field(default="", examples=["Person detected past restricted line after hours."])
    metadata: dict[str, Any] = Field(default_factory=dict)

class BriefRequest(BaseModel):
    query: str = Field(..., min_length=2, examples=["unauthorized vehicle in loading dock"])
    zone: str | None = Field(default=None)
    severity: str | None = Field(default=None)
    limit: int = Field(default=6, ge=1, le=20)


@app.get("/health", tags=["system"])
async def health_check():
    """Unauthenticated health probe for Render cold-start checks & uptime monitors."""
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.app_version,
        "cloud_mode": settings.cloud_mode,
        "queue_depth": queue_manager.queue.qsize(),
    }


@app.post(
    "/api/v1/ingest/event",
    status_code=status.HTTP_202_ACCEPTED,
    tags=["ingestion"],
    dependencies=[Depends(verify_api_key)],
)
async def ingest_event(payload: EventIngestRequest):
    """Non-blocking event ingestion endpoint. Returns 202 Accepted with a job_id."""
    try:
        record = await queue_manager.enqueue(
            job_type="event",
            camera_id=payload.camera_id,
            zone=payload.zone,
            severity=payload.severity,
            event_type=payload.event_type,
            payload=payload.model_dump(),
        )
    except asyncio.QueueFull as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=str(exc),
        ) from exc

    return {
        "job_id": record.job_id,
        "status": record.status,
        "created_at": record.created_at,
    }


@app.post(
    "/api/v1/ingest/frame",
    status_code=status.HTTP_202_ACCEPTED,
    tags=["ingestion"],
    dependencies=[Depends(verify_api_key)],
)
async def ingest_frame(
    file: UploadFile = File(...),
    camera_id: str = Form("cam_upload_01"),
    zone: str = Form("main_entrance"),
    severity: str = Form("medium"),
    event_type: str = Form("frame_capture"),
):
    """Non-blocking image frame upload. Queues OpenCV/YOLOv8n detection + ChromaDB indexing."""
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file must be an image.",
        )

    if severity not in {"low", "medium", "high", "critical"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="severity must be one of: low, medium, high, critical",
        )

    image_bytes = await file.read()
    if len(image_bytes) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Empty file.")

    try:
        record = await queue_manager.enqueue(
            job_type="frame",
            camera_id=camera_id,
            zone=zone,
            severity=severity,
            event_type=event_type,
            payload={
                "filename": file.filename,
                "content_type": file.content_type,
                "size_bytes": len(image_bytes),
            },
            frame_bytes=image_bytes,
        )
    except asyncio.QueueFull as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=str(exc),
        ) from exc

    return {
        "job_id": record.job_id,
        "status": record.status,
        "created_at": record.created_at,
    }


@app.get(
    "/api/v1/search",
    tags=["search"],
    dependencies=[Depends(verify_api_key)],
)

async def search_events(
    q: str = Query(..., min_length=2, description="Natural-language search query"),
    zone: str | None = Query(default=None),
    severity: str | None = Query(default=None),
    limit: int = Query(default=10, ge=1, le=50),
):
    """Hybrid search combining ChromaDB vector similarity with zone/severity filters."""
    results = await asyncio.to_thread(
        vector_store.search,
        query=q,
        zone=zone,
        severity=severity,
        limit=limit,
    )
    return {"query": q, "count": len(results), "results": results}

@app.post(
    "/api/v1/brief",
    response_model=IncidentBrief,
    tags=["reasoning"],
    dependencies=[Depends(verify_api_key)],
)
async def create_incident_brief(payload: BriefRequest):
    """Generate a structured Incident Brief from correlated ChromaDB events (via Groq or fallback)."""
    brief = await asyncio.to_thread(
        generate_incident_brief,
        query=payload.query,
        zone=payload.zone,
        severity=payload.severity,
        limit=payload.limit,
    )
    return brief
    
@app.get(
    "/api/v1/jobs",
    response_model=list[JobRecord],
    tags=["jobs"],
    dependencies=[Depends(verify_api_key)],
)
async def list_jobs(limit: int = Query(default=50, ge=1, le=200)):
    return queue_manager.list_jobs(limit=limit)


@app.get(
    "/api/v1/jobs/{job_id}",
    response_model=JobRecord,
    tags=["jobs"],
    dependencies=[Depends(verify_api_key)],
)
async def get_job(job_id: str):
    record = queue_manager.get_job(job_id)
    if not record:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    return record


@app.get(
    "/api/v1/metrics",
    tags=["system"],
    dependencies=[Depends(verify_api_key)],
)
async def get_metrics():
    return queue_manager.get_metrics()