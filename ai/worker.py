from __future__ import annotations

import asyncio
import hmac
import math
from datetime import UTC, date, datetime
from functools import lru_cache
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, Header, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictStr, field_validator, model_validator

from ai import answer
from ai.config import RAG_INDEX_PATH, RAG_MIN_SCORE, RAG_MODEL_CACHE, SERVICE_TOKEN, SUMMARY_PATH
from ai.index import IndexUnavailableError, KnowledgeIndex, QueryTooLongError, verified_index_digest

app = FastAPI(title="MedAssist Private AI", version="1.0.0", docs_url=None, redoc_url=None, openapi_url=None)
_slot = asyncio.Lock()
MAX_SUMMARY_BYTES = 64 * 1024


class EvaluationRun(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date: date
    index_digest: str = Field(pattern=r"^[0-9a-f]{64}$")
    n: int = Field(gt=0)
    sample_id: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$")
    accuracy_reviewed: int | None = Field(default=None, gt=0)
    accuracy_correct: int | None = Field(default=None, ge=0)
    accuracy: float | None = Field(default=None, ge=0, le=1, allow_inf_nan=False)
    faithfulness: float | None = Field(default=None, ge=0, le=1, allow_inf_nan=False)
    retrieval_quality: float | None = Field(default=None, ge=0, le=1, allow_inf_nan=False)
    latency_ms: float | None = Field(default=None, ge=0, allow_inf_nan=False)

    @model_validator(mode="after")
    def accuracy_sample(self):
        reviewed, correct = self.accuracy_reviewed, self.accuracy_correct
        if self.accuracy is None:
            if reviewed is not None or correct is not None:
                raise ValueError("Accuracy counts require a result")
        elif (
            reviewed is None
            or correct is None
            or not correct <= reviewed <= self.n
            or abs(self.accuracy - correct / reviewed) > 0.00001
        ):
            raise ValueError("Accuracy does not match reviewed sample counts")
        return self


class Citation(BaseModel):
    chunk_id: str
    title: str
    url: str
    snippet: str


class Answered(BaseModel):
    status: Literal["answered"]
    text: str
    sources: list[Citation]


class Abstained(BaseModel):
    status: Literal["abstained"]
    reason_code: Literal["insufficient_evidence", "unsupported_answer"]


class EvaluationStatus(BaseModel):
    run: EvaluationRun | None


class WorkerFailure(BaseModel):
    code: Literal[
        "query_too_long",
        "refused",
        "rate_limited",
        "index_unavailable",
        "not_configured",
        "busy",
        "upstream_failure",
        "deadline_expired",
    ]


class AnswerRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question: StrictStr = Field(min_length=1, max_length=1200)
    category: Literal["Symptoms", "Treatments", "Drug interactions", "Preventive care"]
    region_labels: list[StrictStr] = Field(max_length=24)
    external_ok: StrictBool = Field(json_schema_extra={"const": True})
    deadline_utc: datetime

    @field_validator("region_labels")
    @classmethod
    def valid_region_labels(cls, labels: list[str]) -> list[str]:
        if any(not label.strip() or len(label) > 120 for label in labels):
            raise ValueError("Invalid region label")
        return labels

    @field_validator("external_ok")
    @classmethod
    def require_consent(cls, value: bool) -> bool:
        if value is not True:
            raise ValueError("external_ok must be true")
        return value

    @field_validator("deadline_utc")
    @classmethod
    def utc_deadline(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None or value.utcoffset().total_seconds() != 0:
            raise ValueError("deadline_utc must use UTC")
        return value


@lru_cache(maxsize=1)
def _index():
    return KnowledgeIndex.load(RAG_INDEX_PATH, RAG_MODEL_CACHE, RAG_MIN_SCORE)


def _failure(code: str, status: int, headers=None):
    return JSONResponse({"code": code}, status_code=status, headers=headers or {})


@app.middleware("http")
async def sanitize_validation(request: Request, call_next):
    if request.url.path.startswith("/internal/v1/"):
        authorization = request.headers.get("authorization", "")
        if len(SERVICE_TOKEN) < 32 or not hmac.compare_digest(authorization, f"Bearer {SERVICE_TOKEN}"):
            return _failure("not_configured", 503)
    try:
        return await call_next(request)
    except Exception:
        return _failure("upstream_failure", 502)


@app.post(
    "/internal/v1/answer",
    response_model=Answered | Abstained,
    responses={
        422: {"model": WorkerFailure},
        429: {"model": WorkerFailure},
        502: {"model": WorkerFailure},
        503: {"model": WorkerFailure},
        504: {"model": WorkerFailure},
    },
    openapi_extra={"security": [{"ServiceBearer": []}]},
)
async def answer_question(body: AnswerRequest, authorization: str | None = Header(default=None)):
    expected = f"Bearer {SERVICE_TOKEN}"
    if len(SERVICE_TOKEN) < 32 or not authorization or not hmac.compare_digest(authorization, expected):
        return _failure("not_configured", 503)
    deadline = body.deadline_utc
    if deadline.tzinfo is None or deadline.astimezone(UTC) <= datetime.now(UTC):
        return _failure("deadline_expired", 504)
    if answer.refusal_reason(body.question):
        return _failure("refused", 422)
    if _slot.locked():
        return _failure("busy", 503)
    if not await _slot.acquire():
        return _failure("busy", 503)
    loop = asyncio.get_running_loop()
    work = loop.run_in_executor(None, _answer_sync, body)
    work.add_done_callback(lambda _: loop.call_soon_threadsafe(_slot.release))
    try:
        remaining = (deadline.astimezone(UTC) - datetime.now(UTC)).total_seconds()
        result = await asyncio.wait_for(asyncio.shield(work), timeout=max(0.001, remaining))
        if datetime.now(UTC) >= deadline.astimezone(UTC):
            return _failure("deadline_expired", 504)
        return result
    except TimeoutError:
        return _failure("deadline_expired", 504)
    except QueryTooLongError:
        return _failure("query_too_long", 422)
    except answer.AnswerRateLimited as exc:
        return _failure("rate_limited", 429, {"Retry-After": exc.retry_after} if exc.retry_after else {})
    except answer.AnswerNotConfigured:
        return _failure("not_configured", 503)
    except answer.AnswerUnavailable:
        return _failure("upstream_failure", 502)
    except IndexUnavailableError:
        return _failure("index_unavailable", 503)
    except Exception:
        return _failure("upstream_failure", 502)


def _answer_sync(body: AnswerRequest):
    hits = _index().search(body.question, body.region_labels)
    passages = answer._bounded_hits(hits)
    if not passages:
        return {"status": "abstained", "reason_code": "insufficient_evidence"}
    deadline = body.deadline_utc.astimezone(UTC)
    if datetime.now(UTC) >= deadline:
        raise TimeoutError("deadline_expired")
    text, sources = answer.generate_answer(body.question, passages, category=body.category, deadline=deadline)
    if not text:
        return {"status": "abstained", "reason_code": "unsupported_answer"}
    if not answer.validate_answer_sources(text, sources, passages):
        raise answer.AnswerUnavailable("invalid")
    return {"status": "answered", "text": text, "sources": sources}


@app.get(
    "/internal/v1/evaluation",
    response_model=EvaluationStatus,
    responses={503: {"model": WorkerFailure}},
    openapi_extra={"security": [{"ServiceBearer": []}]},
)
def evaluation(authorization: str | None = Header(default=None)):
    if (
        len(SERVICE_TOKEN) < 32
        or not authorization
        or not hmac.compare_digest(authorization, f"Bearer {SERVICE_TOKEN}")
    ):
        return _failure("not_configured", 503)
    try:
        with SUMMARY_PATH.open("rb") as summary:
            raw = summary.read(MAX_SUMMARY_BYTES + 1)
    except FileNotFoundError:
        return {"run": None}
    except OSError:
        return _failure("index_unavailable", 503)
    if (
        len(raw) > MAX_SUMMARY_BYTES
        or RAG_MIN_SCORE is None
        or not math.isfinite(RAG_MIN_SCORE)
        or not -1 <= RAG_MIN_SCORE <= 1
    ):
        return _failure("index_unavailable", 503)
    try:
        run = EvaluationRun.model_validate_json(raw, strict=True)
        metadata = RAG_INDEX_PATH.stat()
        digest = _summary_index_digest(RAG_INDEX_PATH, RAG_MODEL_CACHE, metadata.st_size, metadata.st_mtime_ns)
        if run.index_digest != digest:
            raise ValueError
        return {"run": run.model_dump(mode="json")}
    except Exception:
        return _failure("index_unavailable", 503)


@lru_cache(maxsize=1)
def _summary_index_digest(path: Path, model_cache: Path, _size: int, _modified: int) -> str:
    return verified_index_digest(path, model_cache)


@app.exception_handler(Exception)
async def catch_all(_request: Request, _exc: Exception):
    return _failure("upstream_failure", 502)


@app.exception_handler(RequestValidationError)
async def invalid_request(_request: Request, _exc: RequestValidationError):
    return _failure("upstream_failure", 502)


def private_openapi():
    schema = app.openapi()
    schema["components"] = schema.get("components", {})
    schema["components"]["securitySchemes"] = {"ServiceBearer": {"type": "http", "scheme": "bearer"}}
    return schema
