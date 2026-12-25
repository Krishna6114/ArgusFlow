import hashlib
import logging
import math
import re
from typing import Any

import chromadb
from chromadb.api.types import Documents, EmbeddingFunction, Embeddings
from chromadb.utils import embedding_functions

from app.config import settings

logger = logging.getLogger("argusflow.vector_store")


class LightweightHashEmbedding(EmbeddingFunction[Documents]):
    """Pure-Python, zero-dependency fallback embedding for Python 3.14 / 512MB cloud tiers."""

    def __init__(self, dim: int = 256) -> None:
        self.dim = dim

    def __call__(self, input: Documents) -> Embeddings:
        vectors: Embeddings = []
        for text in input:
            vec = [0.0] * self.dim
            tokens = re.findall(r"[a-z0-9]+", text.lower())
            for token in tokens:
                digest = int(hashlib.md5(token.encode("utf-8")).hexdigest(), 16)
                idx = digest % self.dim
                sign = 1.0 if ((digest >> 8) & 1) == 0 else -1.0
                vec[idx] += sign
            norm = math.sqrt(sum(v * v for v in vec)) or 1.0
            vectors.append([v / norm for v in vec])
        return vectors


class VectorStore:
    """ChromaDB wrapper with local sentence-transformers and lightweight pure-Python fallback."""

    def __init__(self, persist_dir: str = "./chroma_data", collection_name: str = "argus_events") -> None:
        self.persist_dir = persist_dir
        self.collection_name = collection_name
        self._client = None
        self._collection = None

    def _init_collection(self) -> None:
        if self._collection is not None:
            return

        self._client = chromadb.PersistentClient(path=self.persist_dir)
        embed_fn = None

        if not settings.cloud_mode:
            try:
                embed_fn = embedding_functions.SentenceTransformerEmbeddingFunction(
                    model_name="all-MiniLM-L6-v2"
                )
                logger.info("Using SentenceTransformer (all-MiniLM-L6-v2) embeddings.")
            except Exception as exc:
                logger.warning("SentenceTransformer unavailable (%s). Using lightweight hash embedder.", exc)
                embed_fn = LightweightHashEmbedding()
        else:
            logger.info("CLOUD_MODE=true: using lightweight hash embedder.")
            embed_fn = LightweightHashEmbedding()

        self._collection = self._client.get_or_create_collection(
            name=self.collection_name,
            embedding_function=embed_fn,
            metadata={"hnsw:space": "cosine"},
        )

    def index_event(
        self,
        job_id: str,
        summary_text: str,
        camera_id: str,
        zone: str,
        severity: str,
        event_type: str,
        timestamp: str,
        job_type: str = "event",
    ) -> None:
        """Store an event summary + structured metadata in ChromaDB."""
        self._init_collection()
        self._collection.upsert(
            ids=[job_id],
            documents=[summary_text],
            metadatas=[
                {
                    "job_id": job_id,
                    "camera_id": camera_id,
                    "zone": zone,
                    "severity": severity,
                    "event_type": event_type,
                    "timestamp": timestamp,
                    "job_type": job_type,
                }
            ],
        )

    def search(
        self,
        query: str,
        zone: str | None = None,
        severity: str | None = None,
        limit: int = 10,
    ) -> list[dict[str, Any]]:
        """Hybrid search: metadata filters (zone/severity) + cosine vector similarity."""
        self._init_collection()
        if self._collection.count() == 0:
            return []

        conditions: list[dict[str, Any]] = []
        if zone:
            conditions.append({"zone": zone})
        if severity:
            conditions.append({"severity": severity})

        where_filter: dict[str, Any] | None = None
        if len(conditions) == 1:
            where_filter = conditions[0]
        elif len(conditions) > 1:
            where_filter = {"$and": conditions}

        n_results = min(limit, self._collection.count())
        query_kwargs: dict[str, Any] = {
            "query_texts": [query],
            "n_results": n_results,
            "include": ["documents", "metadatas", "distances"],
        }
        if where_filter:
            query_kwargs["where"] = where_filter

        results = self._collection.query(**query_kwargs)
        ids = results.get("ids", [[]])[0]
        docs = results.get("documents", [[]])[0]
        metas = results.get("metadatas", [[]])[0]
        dists = results.get("distances", [[]])[0]

        matches: list[dict[str, Any]] = []
        for idx, doc_id in enumerate(ids):
            distance = dists[idx] if idx < len(dists) else None
            similarity = round(1.0 - distance, 4) if distance is not None else None
            matches.append(
                {
                    "job_id": doc_id,
                    "summary": docs[idx] if idx < len(docs) else "",
                    "score": similarity,
                    "metadata": metas[idx] if idx < len(metas) else {},
                }
            )
        return matches


vector_store = VectorStore()