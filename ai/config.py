"""Configure the private runtime from the launcher's allowlisted environment."""

import math
import os
from pathlib import Path


def _cutoff() -> float | None:
    raw = os.getenv("RAG_MIN_SCORE", "").strip()
    if not raw:
        return None
    score = float(raw)
    if not math.isfinite(score) or not -1 <= score <= 1:
        raise ValueError("RAG_MIN_SCORE must be a finite value from -1 to 1.")
    return score


GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
RAG_DOCUMENTS_DIR = Path(os.getenv("RAG_DOCUMENTS_DIR", "kb/documents"))
RAG_INDEX_PATH = Path(os.getenv("RAG_INDEX_PATH", "kb/index.npz"))
RAG_MODEL_CACHE = Path(os.getenv("RAG_MODEL_CACHE", ".model-cache"))
RAG_MIN_SCORE = _cutoff()
SERVICE_TOKEN = os.getenv("AI_SERVICE_TOKEN", "")
SUMMARY_PATH = Path(os.getenv("AI_SUMMARY_PATH", "backend/eval/results/summary.json"))
