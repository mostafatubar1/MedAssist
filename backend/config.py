from __future__ import annotations

import math
import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[1] / ".env", override=False)


def _csv_env(name: str, default: str) -> list[str]:
    return [item.strip() for item in os.getenv(name, default).split(",") if item.strip()]


DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./medassist.db")
JWT_SECRET = os.getenv("JWT_SECRET", "")
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_MINUTES = int(os.getenv("JWT_EXPIRE_MINUTES", "120"))
CORS_ORIGINS = _csv_env("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")

GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
RAG_DOCUMENTS_DIR = Path(os.getenv("RAG_DOCUMENTS_DIR", "kb/documents"))
RAG_INDEX_PATH = Path(os.getenv("RAG_INDEX_PATH", "kb/index.npz"))
RAG_MODEL_CACHE = Path(os.getenv("RAG_MODEL_CACHE", ".model-cache"))


def _rag_minimum_score() -> float | None:
    raw = os.getenv("RAG_MIN_SCORE", "").strip()
    if not raw:
        return None
    try:
        score = float(raw)
    except ValueError:
        raise ValueError("RAG_MIN_SCORE must be a finite value from -1 to 1.") from None
    if not math.isfinite(score) or not -1 <= score <= 1:
        raise ValueError("RAG_MIN_SCORE must be a finite value from -1 to 1.")
    return score


RAG_MIN_SCORE = _rag_minimum_score()
