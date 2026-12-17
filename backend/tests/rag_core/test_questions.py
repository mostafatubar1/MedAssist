from __future__ import annotations

import json
from types import SimpleNamespace
from uuid import uuid4

import groq
from sqlalchemy import func, select

from backend.main import app
from backend.models import QuestionModel
from backend.rag_core import answer as adapter
from backend.rag_core.answer import AnswerUnavailable, _validated_result, refusal_reason
from backend.rag_core.index import IndexUnavailableError
from backend.rag_core.router import get_generator, get_index_loader
from backend.tests.conftest import register_verified


def signup(client, email="rag-coursework@example.com"):
    response = register_verified(client, {
        "email": email, "password": "a sufficiently long password", "role": "patient"
    })
    return response.json()


class FakeIndex:
    def __init__(self, hits):
        self.hits = hits
        self.calls = []

    def search(self, question, region_labels=()):
        self.calls.append((question, region_labels))
        return self.hits


def override(client, index, generator):
    app.dependency_overrides[get_index_loader] = lambda: lambda: index
    app.dependency_overrides[get_generator] = lambda: generator


def clear_overrides():
    app.dependency_overrides.pop(get_index_loader, None)
    app.dependency_overrides.pop(get_generator, None)


def test_question_requires_per_submit_approval_and_refuses_personal_content(client, db):
    identity = signup(client)
    headers = {"Authorization": f"Bearer {identity['access_token']}"}
    payload = {"request_id": str(uuid4()), "text": "What is a polygon?", "category": "Symptoms", "external_ok": False}
    assert client.post("/api/rag/questions", json=payload, headers=headers).status_code == 422
    payload.update(text="My name is Jane and what is a polygon?", external_ok=True)
    assert client.post("/api/rag/questions", json=payload, headers=headers).status_code == 422
    assert db.scalar(select(func.count()).select_from(QuestionModel)) == 0


def test_zero_call_abstention_and_one_call_cited_answer(client, db):
    identity = signup(client)
    headers = {"Authorization": f"Bearer {identity['access_token']}"}
    index = FakeIndex([])
    def forbidden(*_args):
        raise AssertionError("provider must not run without evidence")
    override(client, index, forbidden)
    try:
        payload = {"request_id": str(uuid4()), "text": "What is a polygon?", "category": "Symptoms", "external_ok": True}
        empty = client.post("/api/rag/questions", json=payload, headers=headers)
        assert empty.status_code == 201, empty.text
        assert empty.json()["question"]["status"] == "abstained"
        assert empty.json()["answer"] is None
        assert len(index.calls) == 1

        hit = {"chunk_id": "demo:abc:0001", "title": "Course note", "url": "https://example.test/lesson", "text": "A polygon has three or more straight sides."}
        index.hits = [hit]
        calls = []
        def fake_generator(question, hits):
            calls.append((question, hits))
            return "A polygon has three or more straight sides. [1]", [{"chunk_id": hit["chunk_id"], "title": hit["title"], "url": hit["url"], "snippet": hit["text"]}]
        app.dependency_overrides[get_generator] = lambda: fake_generator
        payload["request_id"] = str(uuid4())
        answered = client.post("/api/rag/questions", json=payload, headers=headers)
        assert answered.status_code == 201, answered.text
        result = answered.json()
        assert result["question"]["status"] == "answered"
        assert result["answer"]["grounding_confidence"] is None
        assert len(calls) == 1
        assert client.post("/api/rag/questions", json=payload, headers=headers).status_code == 409
        assert len(calls) == 1

        other = signup(client, "second-rag-coursework@example.com")
        foreign = client.get("/api/rag/questions", headers={"Authorization": f"Bearer {other['access_token']}"})
        assert foreign.json() == []
        listed = client.get("/api/rag/questions", headers=headers)
        assert len(listed.json()) == 2
        result_id = result["answer"]["id"]
        feedback_path = f"/api/rag/answers/{result_id}/feedback"
        assert client.post(feedback_path, json={"rating": "helpful"}, headers=headers).status_code == 201
        assert client.post(feedback_path, json={"rating": "helpful"}, headers=headers).status_code == 409
        assert client.get(feedback_path, headers={"Authorization": f"Bearer {other['access_token']}"}).status_code == 404
        assert client.put(feedback_path, json={"rating": "accuracy-concern"}, headers=headers).json()["rating"] == "accuracy-concern"
        assert client.delete(feedback_path, headers=headers).status_code == 204
    finally:
        clear_overrides()


def test_index_load_failure_preserves_approved_submission(client, monkeypatch):
    identity = signup(client)
    headers = {"Authorization": f"Bearer {identity['access_token']}"}
    index_calls = []
    provider_calls = []

    def missing_index():
        index_calls.append(1)
        raise IndexUnavailableError("Failed to open /private/index.npz")

    monkeypatch.setitem(app.dependency_overrides, get_index_loader, lambda: missing_index)
    monkeypatch.setitem(app.dependency_overrides, get_generator, lambda: lambda *args: provider_calls.append(args))
    payload = {"request_id": str(uuid4()), "text": "What is a polygon?", "category": "Symptoms", "external_ok": False}
    assert client.post("/api/rag/questions", json=payload, headers=headers).status_code == 422
    assert not index_calls
    assert client.get("/api/rag/questions", headers=headers).json() == []

    payload["external_ok"] = True
    response = client.post("/api/rag/questions", json=payload, headers=headers)
    assert response.status_code == 503
    detail = "The local knowledge base is unavailable."
    assert response.json() == {"detail": detail}
    assert client.post("/api/rag/questions", json=payload, headers=headers).status_code == 409
    assert len(index_calls) == 1
    assert not provider_calls

    [entry] = client.get("/api/rag/questions", headers=headers).json()
    assert entry["question"]["text"] == payload["text"]
    assert entry["question"]["status"] == "failed"
    assert entry["reason"] == detail
    assert entry["answer"] is None


def test_citation_validation_rejects_fabricated_chunk_reference():
    passage = {"chunk_id": "note:hash:0001", "title": "Notes", "url": "https://example.test/notes", "text": "A polygon has three or more straight sides."}
    raw = json.dumps({"abstain": False, "claims": [{"text": "A polygon has three or more straight sides.", "ref": "S2", "quote": passage["text"]}]})
    try:
        _validated_result(raw, [passage])
    except AnswerUnavailable:
        return
    raise AssertionError("unmatched source label should be rejected")


def test_general_diagnosis_definition_is_not_refused_but_personal_request_is():
    assert refusal_reason("What does diagnosis mean in a textbook?") is None
    assert refusal_reason("Can you diagnose my pain?")


def test_locked_groq_adapter_sends_one_completion_with_compatible_reasoning_options(monkeypatch):
    quote = "A polygon has three or more straight sides."
    passage = {
        "chunk_id": "note:hash:0001", "title": "Notes", "url": "https://example.org/notes",
        "text": f"This passage is about geometry. {quote}",
    }
    calls = []

    def create(**kwargs):
        calls.append(kwargs)
        content = json.dumps({"abstain": False, "claims": [{"text": quote, "ref": "S1", "quote": quote}]})
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=content))])

    def fake_groq(**kwargs):
        assert kwargs == {"api_key": "fixture-key", "max_retries": 0, "timeout": 20.0}
        return SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))

    monkeypatch.setattr(groq, "Groq", fake_groq)
    monkeypatch.setattr(adapter, "GROQ_API_KEY", "fixture-key")
    adapter._client.cache_clear()
    try:
        answer, sources = adapter.generate_answer("What is a polygon?", [passage])
    finally:
        adapter._client.cache_clear()
    assert answer == f"{quote} [1]"
    assert sources[0]["snippet"] == quote
    assert len(calls) == 1
    assert calls[0]["model"] == "openai/gpt-oss-120b"
    assert calls[0]["include_reasoning"] is False
    assert "reasoning_format" not in calls[0]
    output = calls[0]["response_format"]
    assert output["type"] == "json_schema"
    assert output["json_schema"]["strict"] is True
    claim = output["json_schema"]["schema"]["properties"]["claims"]["items"]
    assert claim["required"] == ["text", "ref", "quote"]
