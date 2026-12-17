from uuid import uuid4

import pytest
from pydantic import ValidationError

from shared.python.schemas import AdminQueueItem, BodyMapContext, QuestionCreate


def question_payload(**fields):
    return {
        "request_id": str(uuid4()), "text": " A general question ", "category": "Preventive care",
        "external_ok": True, **fields,
    }


def test_question_contract_uses_auth_identity_and_bounds_text():
    assert QuestionCreate.model_validate(question_payload()).text == "A general question"
    for fields in [
        {"patient_id": str(uuid4())},
        {"text": " "},
        {"text": "a" * 1201},
        {"category": "Unknown"},
        {"external_ok": "yes"},
    ]:
        with pytest.raises(ValidationError):
            QuestionCreate.model_validate(question_payload(**fields))


def test_body_map_has_distinct_areas_and_strict_severity():
    area = {"id": "area", "region": "Area", "pain_type": "Other", "severity": 1, "duration": " Today "}
    data = {"created_at": "2026-01-01T00:00:00Z", "areas": [area]}
    assert BodyMapContext.model_validate(data).areas[0].duration == "Today"
    for areas in ([area, area], [{**area, "severity": 2.0}], [{**area, "severity": "2"}], [{**area, "duration": " "}]):
        with pytest.raises(ValidationError):
            BodyMapContext.model_validate({**data, "areas": areas})


def test_admin_projection_only_serializes_metadata():
    row = AdminQueueItem.model_validate({
        "id": uuid4(), "status": "answered", "created_at": "2026-01-01T00:00:00",
        "patient_id": uuid4(), "text": "Not approved for admins",
    })
    data = row.model_dump(mode="json")
    assert set(data) == {"id", "status", "created_at"}
    assert data["created_at"].endswith("Z")


def test_validation_errors_do_not_echo_input(client):
    response = client.post("/api/auth/signup", json={
        "email": "private-address", "password": "secret1", "private-key": "private-value",
    })
    assert response.status_code == 422
    for value in ("private-address", "secret1", "private-key", "private-value", '"input"'):
        assert value not in response.text
