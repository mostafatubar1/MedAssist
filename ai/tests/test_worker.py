import threading
import time
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from ai import worker

TOKEN = "x" * 40


def payload(**changes):
    value = {
        "question": "What is a polygon?",
        "category": "Symptoms",
        "region_labels": [],
        "external_ok": True,
        "deadline_utc": (datetime.now(UTC) + timedelta(minutes=2)).isoformat(),
    }
    return value | changes


class FakeIndex:
    def __init__(self, hits):
        self.hits = hits

    def search(self, _question, _labels):
        return self.hits


class FakeProvider:
    def __init__(self, started=None, release=None):
        self.calls = 0
        self.started = started
        self.release = release
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self.create))

    def create(self, **_kwargs):
        self.calls += 1
        if self.started:
            self.started.set()
        if self.release:
            self.release.wait(3)
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content='{"excerpts":["S1"]}'))])


def fixture_hits():
    return [
        {
            "chunk_id": "fixture:1",
            "title": "Synthetic geometry",
            "url": "https://example.org/shape",
            "text": "A polygon is a closed plane figure with straight sides.",
        }
    ]


def setup_success(monkeypatch, hits=None, provider=None):
    provider = provider or FakeProvider()
    monkeypatch.setattr(worker, "SERVICE_TOKEN", TOKEN)
    monkeypatch.setattr(worker, "_index", lambda: FakeIndex(fixture_hits() if hits is None else hits))
    monkeypatch.setattr(worker.answer, "_client", lambda: provider)
    return provider


def test_auth_fails_closed_before_question_processing(monkeypatch):
    monkeypatch.setattr(worker, "SERVICE_TOKEN", "x" * 40)
    response = TestClient(worker.app).post(
        "/internal/v1/answer",
        json={
            "question": "general question",
            "category": "Symptoms",
            "region_labels": [],
            "external_ok": True,
            "deadline_utc": (datetime.now(UTC) + timedelta(minutes=2)).isoformat(),
        },
    )
    assert response.status_code == 503
    assert response.json() == {"code": "not_configured"}


def test_private_contract_rejects_extra_fields(monkeypatch):
    monkeypatch.setattr(worker, "SERVICE_TOKEN", "x" * 40)
    response = TestClient(worker.app).post(
        "/internal/v1/answer",
        headers={"Authorization": "Bearer " + "x" * 40},
        json={
            "question": "general question",
            "category": "Symptoms",
            "region_labels": [],
            "external_ok": True,
            "deadline_utc": (datetime.now(UTC) + timedelta(minutes=2)).isoformat(),
            "patient_id": "secret",
        },
    )
    assert response.status_code == 502
    assert "patient_id" not in response.text


def test_success_calls_fake_provider_once_and_returns_checked_citation(monkeypatch):
    provider = setup_success(monkeypatch)
    response = TestClient(worker.app).post(
        "/internal/v1/answer", headers={"Authorization": "Bearer " + TOKEN}, json=payload()
    )
    assert response.status_code == 200
    assert response.json() == {
        "status": "answered",
        "text": "A polygon is a closed plane figure with straight sides. [1]",
        "sources": [
            {
                "chunk_id": "fixture:1",
                "title": "Synthetic geometry",
                "url": "https://example.org/shape",
                "snippet": "A polygon is a closed plane figure with straight sides.",
            }
        ],
    }
    assert provider.calls == 1


@pytest.mark.parametrize(
    "change",
    [
        {"external_ok": 1},
        {"external_ok": False},
        {"region_labels": [" "]},
        {"region_labels": ["x" * 121]},
        {"deadline_utc": (datetime.now(UTC) + timedelta(minutes=1)).replace(tzinfo=None).isoformat()},
        {
            "deadline_utc": (datetime.now(UTC) + timedelta(minutes=1))
            .astimezone(UTC)
            .replace(tzinfo=UTC)
            .isoformat()
            .replace("+00:00", "+01:00")
        },
    ],
)
def test_invalid_wire_is_sanitized_and_never_calls_provider(monkeypatch, change):
    provider = setup_success(monkeypatch)
    response = TestClient(worker.app).post(
        "/internal/v1/answer", headers={"Authorization": "Bearer " + TOKEN}, json=payload(**change)
    )
    assert response.status_code == 502 and response.json() == {"code": "upstream_failure"}
    assert provider.calls == 0


def test_refusal_and_no_evidence_make_zero_provider_calls(monkeypatch):
    provider = setup_success(monkeypatch)
    client = TestClient(worker.app)
    headers = {"Authorization": "Bearer " + TOKEN}
    refused = client.post(
        "/internal/v1/answer", headers=headers, json=payload(question="What should I do about my symptoms?")
    )
    assert refused.status_code == 422 and refused.json() == {"code": "refused"}
    monkeypatch.setattr(worker, "_index", lambda: FakeIndex([]))
    abstained = client.post("/internal/v1/answer", headers=headers, json=payload())
    assert abstained.status_code == 200 and abstained.json() == {
        "status": "abstained",
        "reason_code": "insufficient_evidence",
    }
    assert provider.calls == 0


def test_supported_evidence_without_supporting_excerpt_is_unsupported_abstention(monkeypatch):
    class EmptyProvider(FakeProvider):
        def create(self, **_kwargs):
            self.calls += 1
            return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content='{"excerpts":[]}'))])

    provider = setup_success(monkeypatch, provider=EmptyProvider())
    response = TestClient(worker.app).post(
        "/internal/v1/answer", headers={"Authorization": "Bearer " + TOKEN}, json=payload()
    )
    assert response.status_code == 200 and response.json() == {
        "status": "abstained",
        "reason_code": "unsupported_answer",
    }
    assert provider.calls == 1


def test_busy_request_is_rejected_until_blocking_work_finishes(monkeypatch):
    started = threading.Event()
    release = threading.Event()
    provider = FakeProvider(started, release)
    setup_success(monkeypatch, provider=provider)
    client = TestClient(worker.app)
    headers = {"Authorization": "Bearer " + TOKEN}
    result = []
    thread = threading.Thread(
        target=lambda: result.append(client.post("/internal/v1/answer", headers=headers, json=payload()))
    )
    thread.start()
    assert started.wait(2)
    busy = client.post("/internal/v1/answer", headers=headers, json=payload())
    assert busy.status_code == 503 and busy.json() == {"code": "busy"}
    release.set()
    thread.join(3)
    assert result[0].status_code == 200 and provider.calls == 1


def test_missing_summary_is_null_and_valid_summary_requires_calibrated_digest(monkeypatch, tmp_path):
    monkeypatch.setattr(worker, "SERVICE_TOKEN", TOKEN)
    monkeypatch.setattr(worker, "RAG_MIN_SCORE", 0.42)
    monkeypatch.setattr(worker, "RAG_INDEX_PATH", tmp_path / "index.npz")
    monkeypatch.setattr(worker, "RAG_MODEL_CACHE", tmp_path / "model")
    worker.RAG_INDEX_PATH.write_bytes(b"synthetic index placeholder")
    monkeypatch.setattr(worker, "_summary_index_digest", lambda *_args: "a" * 64)
    summary = tmp_path / "summary.json"
    monkeypatch.setattr(worker, "SUMMARY_PATH", summary)
    client = TestClient(worker.app)
    headers = {"Authorization": "Bearer " + TOKEN}
    assert client.get("/internal/v1/evaluation", headers=headers).json() == {"run": None}
    summary.write_text(
        '{"date":"2026-12-18","index_digest":"'
        + "a" * 64
        + '","n":4,"sample_id":"synthetic","accuracy_reviewed":2,"accuracy_correct":1,"accuracy":0.5,"faithfulness":0.75,"retrieval_quality":0.8,"latency_ms":12.0}'
    )
    response = client.get("/internal/v1/evaluation", headers=headers)
    assert response.status_code == 200 and response.json()["run"]["index_digest"] == "a" * 64
    summary.write_text(
        '{"date":"2026-12-18","index_digest":"' + "b" * 64 + '","n":4,"sample_id":"synthetic","unexpected":1}'
    )
    assert client.get("/internal/v1/evaluation", headers=headers).status_code == 503


def test_evaluation_rejects_oversized_or_uncalibrated_artifact(monkeypatch, tmp_path):
    monkeypatch.setattr(worker, "SERVICE_TOKEN", TOKEN)
    monkeypatch.setattr(worker, "RAG_MIN_SCORE", None)
    summary = tmp_path / "summary.json"
    summary.write_bytes(b"x" * (worker.MAX_SUMMARY_BYTES + 1))
    monkeypatch.setattr(worker, "SUMMARY_PATH", summary)
    response = TestClient(worker.app).get("/internal/v1/evaluation", headers={"Authorization": "Bearer " + TOKEN})
    assert response.status_code == 503 and response.json() == {"code": "index_unavailable"}


def test_deadline_is_rechecked_after_retrieval_before_provider(monkeypatch):
    provider = setup_success(monkeypatch)

    class SlowIndex(FakeIndex):
        def search(self, question, labels):
            time.sleep(0.06)
            return super().search(question, labels)

    monkeypatch.setattr(worker, "_index", lambda: SlowIndex(fixture_hits()))
    response = TestClient(worker.app).post(
        "/internal/v1/answer",
        headers={"Authorization": "Bearer " + TOKEN},
        json=payload(deadline_utc=(datetime.now(UTC) + timedelta(milliseconds=30)).isoformat()),
    )
    assert response.status_code == 504 and response.json() == {"code": "deadline_expired"}
    assert provider.calls == 0


def test_provider_work_that_finishes_after_deadline_returns_timeout(monkeypatch):
    started = threading.Event()
    release = threading.Event()
    provider = FakeProvider(started, release)
    setup_success(monkeypatch, provider=provider)
    response = TestClient(worker.app).post(
        "/internal/v1/answer",
        headers={"Authorization": "Bearer " + TOKEN},
        json=payload(deadline_utc=(datetime.now(UTC) + timedelta(milliseconds=80)).isoformat()),
    )
    assert response.status_code == 504 and response.json() == {"code": "deadline_expired"}
    assert started.is_set() and provider.calls == 1
    release.set()


def test_missing_provider_configuration_fails_closed(monkeypatch):
    monkeypatch.setattr(worker, "SERVICE_TOKEN", TOKEN)
    monkeypatch.setattr(worker, "_index", lambda: FakeIndex(fixture_hits()))
    monkeypatch.setattr(worker.answer, "GROQ_API_KEY", "")
    worker.answer._client.cache_clear()
    response = TestClient(worker.app).post(
        "/internal/v1/answer", headers={"Authorization": "Bearer " + TOKEN}, json=payload()
    )
    assert response.status_code == 503 and response.json() == {"code": "not_configured"}
    worker.answer._client.cache_clear()
