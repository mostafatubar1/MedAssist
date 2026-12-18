import json
from hashlib import sha256

import pytest

from backend.auth.setup import create_admin
from backend.eval import results_reader
from backend.rag_core.index import build_index
from backend.tests.conftest import register_verified
from backend.tests.rag_core.test_index_build import FakeEncoder, setup_model_cache, write_doc


def test_reviewed_summary_access_and_missing(client, db, tmp_path, monkeypatch):
    monkeypatch.setattr(results_reader, "SUMMARY_PATH", tmp_path / "summary.json")
    assert client.get("/api/eval/status").status_code == 401
    patient = register_verified(client, {
        "email": "eval-patient@example.com",
        "password": "a sufficiently long password",
        "role": "patient",
    }).json()
    assert client.get("/api/eval/status", headers={
        "Authorization": f"Bearer {patient['access_token']}",
    }).status_code == 403
    create_admin(db, "eval-admin@example.com", "a sufficiently long password")
    login = client.post("/api/auth/login", json={
        "email": "eval-admin@example.com", "password": "a sufficiently long password",
    }).json()
    headers = {"Authorization": f"Bearer {login['access_token']}"}
    assert client.get("/api/eval/status", headers=headers).json() == {"run": None}

    path = results_reader.SUMMARY_PATH
    path.write_text('{"private": "secret contents"}', encoding="utf-8")
    response = client.get("/api/eval/status", headers=headers)
    assert response.status_code == 503
    assert "secret contents" not in response.text
    path.write_text("{broken", encoding="utf-8")
    assert client.get("/api/eval/status", headers=headers).status_code == 503
    path.unlink()
    path.mkdir()
    assert client.get("/api/eval/status", headers=headers).status_code == 503
    path.rmdir()
    index_path = tmp_path / "index.npz"
    docs = tmp_path / "docs"
    model_cache = setup_model_cache(tmp_path / "model")
    write_doc(docs, "source-a", "Alpha passage.")
    build_index(docs, index_path, model_cache, encoder=FakeEncoder())
    monkeypatch.setattr(results_reader, "RAG_MODEL_CACHE", model_cache)
    monkeypatch.setattr(results_reader, "RAG_INDEX_PATH", index_path)
    monkeypatch.setattr(results_reader, "RAG_MIN_SCORE", 0.5)
    summary = {
        "date": "2026-12-01", "index_digest": "a" * 64, "n": 3, "sample_id": "synthetic-case-set",
        "accuracy": 0, "accuracy_reviewed": 3, "accuracy_correct": 0, "faithfulness": 0.75, "latency_ms": 120,
    }
    path.write_text(json.dumps(summary), encoding="utf-8")
    assert client.get("/api/eval/status", headers=headers).status_code == 503
    summary["index_digest"] = sha256(index_path.read_bytes()).hexdigest()
    path.write_text(json.dumps(summary), encoding="utf-8")
    response = client.get("/api/eval/status", headers=headers)
    assert response.status_code == 200
    assert response.json() == {"run": {**summary, "retrieval_quality": None}}


def test_invalid_measure_and_oversized_summary(tmp_path, monkeypatch):
    path = tmp_path / "summary.json"
    monkeypatch.setattr(results_reader, "SUMMARY_PATH", path)
    run = {"date": "2026-12-01", "index_digest": "a" * 64, "n": 1, "sample_id": "synthetic-case-set"}
    for contents in (
        json.dumps({**run, "accuracy": 2}),
        json.dumps({**run, "accuracy": True}),
        json.dumps({**run, "unexpected": "individual records"}),
        " " * (results_reader.MAX_SUMMARY_BYTES + 1),
    ):
        path.write_text(contents, encoding="utf-8")
        with pytest.raises(results_reader.SummaryUnavailable):
            results_reader.read_reviewed_summary()
