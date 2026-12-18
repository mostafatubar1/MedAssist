"""Read the operator's reviewed aggregate results without running evaluation."""

from functools import lru_cache
from pathlib import Path
from zipfile import BadZipFile

from pydantic import ValidationError

from backend.config import RAG_INDEX_PATH, RAG_MIN_SCORE, RAG_MODEL_CACHE
from backend.rag_core.index import IndexUnavailableError, verified_index_digest
from shared.python.schemas import EvaluationRun

SUMMARY_PATH = Path(__file__).parent / "results" / "summary.json"
MAX_SUMMARY_BYTES = 64 * 1024


class SummaryUnavailable(Exception):
    """A supplied summary could not be read or validated."""


def read_reviewed_summary() -> EvaluationRun | None:
    try:
        with SUMMARY_PATH.open("rb") as summary:
            contents = summary.read(MAX_SUMMARY_BYTES + 1)
    except FileNotFoundError:
        return None
    except OSError as exc:
        raise SummaryUnavailable from exc

    if len(contents) > MAX_SUMMARY_BYTES:
        raise SummaryUnavailable
    try:
        run = EvaluationRun.model_validate_json(contents, strict=True)
        metadata = RAG_INDEX_PATH.stat()
        if RAG_MIN_SCORE is None or run.index_digest != _index_digest(
            RAG_INDEX_PATH, RAG_MODEL_CACHE, metadata.st_size, metadata.st_mtime_ns,
        ):
            raise SummaryUnavailable
        return run
    except (ValidationError, OSError, ValueError, KeyError, EOFError, BadZipFile, IndexUnavailableError) as exc:
        raise SummaryUnavailable from exc


@lru_cache(maxsize=1)
def _index_digest(path: Path, model_cache: Path, _size: int, _modified: int) -> str:
    return verified_index_digest(path, model_cache)
