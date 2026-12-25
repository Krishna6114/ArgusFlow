import json
import logging
from typing import Any

from pydantic import BaseModel, Field

from app.config import settings
from app.vector_store import vector_store

logger = logging.getLogger("argusflow.reasoner")


class IncidentBrief(BaseModel):
    summary: str
    severity: str = Field(..., pattern="^(low|medium|high|critical)$")
    timeline: list[str]
    probable_cause: str
    recommended_action: str
    engine: str = "groq"  # "groq" | "fallback"
    correlated_events: list[dict[str, Any]] = Field(default_factory=list)


def _severity_rank(severity: str) -> int:
    return {"low": 1, "medium": 2, "high": 3, "critical": 4}.get(severity.lower(), 1)


def _build_fallback_brief(query: str, events: list[dict[str, Any]]) -> IncidentBrief:
    """Deterministic fallback brief used when GROQ_API_KEY is not configured."""
    if not events:
        return IncidentBrief(
            summary=f"No matching events found for query: '{query}'.",
            severity="low",
            timeline=[],
            probable_cause="No correlated telemetry available in the selected scope.",
            recommended_action="Broaden the search filters or wait for new camera/sensor events.",
            engine="fallback",
            correlated_events=[],
        )

    highest = max(events, key=lambda e: _severity_rank(e.get("metadata", {}).get("severity", "low")))
    top_sev = highest.get("metadata", {}).get("severity", "medium").lower()
    timeline = [
        f"[{e.get('metadata', {}).get('timestamp', 'unknown')}] "
        f"{e.get('metadata', {}).get('camera_id', 'cam')} ({e.get('metadata', {}).get('zone', 'zone')}): "
        f"{e.get('summary', '')}"
        for e in sorted(events, key=lambda x: x.get("metadata", {}).get("timestamp", ""))
    ]

    return IncidentBrief(
        summary=f"Correlated {len(events)} event(s) matching '{query}'. Highest severity: {top_sev.upper()}.",
        severity=top_sev,
        timeline=timeline,
        probable_cause="Pattern matched across recent alerts (configure GROQ_API_KEY for LLM root-cause analysis).",
        recommended_action="Inspect the listed camera feeds and verify access logs for the affected zone.",
        engine="fallback",
        correlated_events=events,
    )


def generate_incident_brief(
    query: str,
    zone: str | None = None,
    severity: str | None = None,
    limit: int = 6,
) -> IncidentBrief:
    """Hybrid-retrieve correlated events from ChromaDB and synthesize a structured JSON brief via Groq."""
    events = vector_store.search(query=query, zone=zone, severity=severity, limit=limit)

    if not events or not settings.groq_api_key:
        return _build_fallback_brief(query, events)

    context_lines = []
    for e in events:
        meta = e.get("metadata", {})
        context_lines.append(
            f"- timestamp={meta.get('timestamp')} | camera={meta.get('camera_id')} | "
            f"zone={meta.get('zone')} | severity={meta.get('severity')} | "
            f"event_type={meta.get('event_type')} | summary={e.get('summary')}"
        )
    context_block = "\n".join(context_lines)

    system_prompt = (
        "You are a security operations analyst. Given correlated camera/sensor events, "
        "return ONLY a valid JSON object with these exact keys:\n"
        "- summary (string, 1-2 concise sentences)\n"
        "- severity (one of: 'low', 'medium', 'high', 'critical')\n"
        "- timeline (array of short chronological strings)\n"
        "- probable_cause (string, 1 concise sentence)\n"
        "- recommended_action (string, 1-2 actionable sentences)\n"
        "Do not include markdown fences or extra text."
    )
    user_prompt = f"Investigation query: {query}\n\nCorrelated events:\n{context_block}"

    try:
        from groq import Groq

        client = Groq(api_key=settings.groq_api_key)
        completion = client.chat.completions.create(
            model="openai/gpt-oss-20b",
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.1,
            response_format={"type": "json_object"},
        )
        raw_content = completion.choices[0].message.content or "{}"
        parsed = json.loads(raw_content)

        return IncidentBrief(
            summary=parsed["summary"],
            severity=str(parsed["severity"]).lower(),
            timeline=list(parsed["timeline"]),
            probable_cause=parsed["probable_cause"],
            recommended_action=parsed["recommended_action"],
            engine="groq",
            correlated_events=events,
        )
    except Exception as exc:
        logger.warning("Groq reasoning failed (%s). Returning fallback brief.", exc)
        return _build_fallback_brief(query, events)