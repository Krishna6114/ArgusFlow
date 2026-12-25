# ArgusFlow — AI Surveillance Intelligence & SOC Dashboard

ArgusFlow is a full-stack Security Operations Center (SOC) platform that ingests multi-zone camera and sensor telemetry, indexes events semantically with ChromaDB, and synthesizes structured root-cause incident briefs using Groq LLM (`openai/gpt-oss-20b`).

- **Live Dashboard:** https://argus-flow.vercel.app
- **Live API:** https://argusflow-api.onrender.com
- **Repository:** https://github.com/Krishna6114/ArgusFlow

## Architecture

```text
Telemetry Simulator / Edge Feeds
        │
        ▼
FastAPI Backend (async asyncio.Queue worker)
   ├── Event Ingestion & Normalization
   ├── ChromaDB Vector Store (semantic indexing + hybrid filtering)
   └── Groq LLM Reasoner (openai/gpt-oss-20b, JSON-structured brief + deterministic fallback)
        │
        ▼
React + Vite + Tailwind SOC Dashboard (5 views)

Key Features
Overview: High-level KPIs, active severity distribution, and recent alerts.

Live Monitoring: Real-time camera/sensor event stream with zone and severity filtering.

Incident Center: Correlated security event timelines paired with one-click AI Incident Brief generation (summary, severity, probable cause, recommended action).

Semantic Search: Natural-language search across indexed telemetry via ChromaDB.

System Health: Live backend status, queue metrics, and active reasoning engine visibility.

Cloud-Resilient Fallback: Lightweight hash embeddings for low-RAM free-tier deployments (CLOUD_MODE=true) and deterministic fallback briefs when an LLM key is unavailable.

Tech Stack
Backend: FastAPI, Uvicorn, Pydantic v2, asyncio, ChromaDB, Groq API (openai/gpt-oss-20b), OpenCV (headless), Docker

Frontend: React, Vite, Tailwind CSS

Deployment: Render (Docker, backend) & Vercel (static Vite build, frontend)

Local Development

Backend
cd backend
python -m venv .venv
.venv\Scripts\activate      # Windows
pip install -r requirements.txt
cp .env.example .env        # Add your GROQ_API_KEY
uvicorn app.main:app --reload

Frontend
cd frontend
npm install
npm run dev

Stream Sample Events
# Against local backend
python simulator/stream_events.py --count 6 --delay 0.5

# Against live production backend
python simulator/stream_events.py --url [https://argusflow-api.onrender.com](https://argusflow-api.onrender.com) --count 6 --delay 0.5

Environment Variables
Backend (Render / .env)
CLOUD_MODE=true

ENVIRONMENT=production

GROQ_API_KEY=<your-groq-api-key>

API_KEY=<your-shared-api-key>

CORS_ORIGINS=https://argus-flow.vercel.app

Frontend (Vercel)
VITE_API_BASE_URL=https://argusflow-api.onrender.com

VITE_API_KEY=<your-shared-api-key>

Deployment
Backend: Containerized with backend/Dockerfile (python:3.11-slim + opencv-python-headless) and deployed as a Docker Web Service on Render.

Frontend: Deployed as a Vite static site on Vercel from the frontend/ root directory.