"""Read the operator's reviewed aggregate results without running evaluation."""

from pathlib import Path

from pydantic import ValidationError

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
        return EvaluationRun.model_validate_json(contents, strict=True)
    except ValidationError as exc:
        raise SummaryUnavailable from exc
