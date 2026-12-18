from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from sqlalchemy import select

from backend.auth.setup import create_admin
from backend.models import (
    AnswerModel,
    AuditLogEntryModel,
    ConsentSettingModel,
    PatientModel,
    QuestionModel,
)
from backend.tests.conftest import register_verified


def signup(client, email: str, role: str) -> dict:
    response = register_verified(client, {
        "email": email,
        "password": "a sufficiently long password",
        "role": role,
    })
    return response.json()


def auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def make_assigned_patient(client, db):
    doctor = signup(client, "thread-doctor@example.com", "doctor")
    patient_user = signup(client, "thread-patient@example.com", "patient")
    doctor_id = UUID(doctor["user"]["id"])
    patient_id = UUID(patient_user["user"]["patient_id"])
    patient = db.get(PatientModel, patient_id)
    patient.doctor_id = doctor_id
    consent = db.scalar(select(ConsentSettingModel).where(
        ConsentSettingModel.patient_id == patient_id,
        ConsentSettingModel.data_category == "Conversation history",
    ))
    consent.shared = True
    db.commit()
    return doctor, patient_user, patient_id, doctor_id


def test_doctor_reads_assigned_consented_chronological_projection_and_metadata_audit(client, db):
    doctor, _patient_user, patient_id, doctor_id = make_assigned_patient(client, db)
    start = datetime(2026, 1, 1, tzinfo=UTC)
    older = QuestionModel(
        author_id=db.get(PatientModel, patient_id).user_id,
        patient_id=patient_id,
        doctor_id=doctor_id,
        text="First coursework question",
        status="answered",
        created_at=start,
    )
    newer = QuestionModel(
        author_id=db.get(PatientModel, patient_id).user_id,
        patient_id=patient_id,
        doctor_id=doctor_id,
        text="Second coursework question",
        status="answered",
        created_at=start + timedelta(minutes=2),
    )
    db.add_all([older, newer])
    db.flush()
    db.add_all([
        AnswerModel(
            question_id=older.id,
            text="First answer",
            sources=[{"title": "Old reference", "url": "https://example.com/old", "snippet": "private excerpt"}],
            created_at=start + timedelta(minutes=1),
        ),
        AnswerModel(
            question_id=newer.id,
            text="Second answer",
            sources=[],
            created_at=start + timedelta(minutes=3),
        ),
    ])
    db.commit()

    response = client.get(
        f"/api/patient-memory/{patient_id}", headers=auth(doctor["access_token"])
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert set(data) == {"patient_id", "doctor_id", "updated_at", "messages"}
    assert data["patient_id"] == str(patient_id)
    assert data["doctor_id"] == str(doctor_id)
    assert [(item["role"], item["content"], item["has_reference"]) for item in data["messages"]] == [
        ("patient", "First coursework question", False),
        ("assistant", "First answer", True),
        ("patient", "Second coursework question", False),
        ("assistant", "Second answer", False),
    ]
    assert [item["timestamp"] for item in data["messages"]] == sorted(
        item["timestamp"] for item in data["messages"]
    )
    assert data["messages"][0]["status"] == "answered"
    assert data["messages"][0]["question_id"] == data["messages"][1]["question_id"]
    assert data["messages"][1]["sources"][0]["title"] == "Old reference"
    assert data["messages"][1]["sources"][0]["snippet"] == "private excerpt"
    assert "patient_context" not in data

    audit = db.scalar(select(AuditLogEntryModel).where(
        AuditLogEntryModel.actor_id == doctor_id,
        AuditLogEntryModel.action == "patient_memory.read",
    ))
    assert audit is not None
    assert audit.target_id == patient_id
    assert "coursework" not in audit.action
    assert "reference" not in audit.action


def test_missing_assignment_and_revoked_consent_are_indistinguishable_and_not_audited(client, db):
    doctor, _patient_user, patient_id, doctor_id = make_assigned_patient(client, db)
    headers = auth(doctor["access_token"])

    patient = db.get(PatientModel, patient_id)
    patient.doctor_id = None
    db.commit()
    assert client.get(f"/api/patient-memory/{patient_id}", headers=headers).status_code == 404
    assert db.scalar(select(AuditLogEntryModel.id).where(
        AuditLogEntryModel.actor_id == doctor_id
    )) is None

    patient.doctor_id = doctor_id
    consent = db.scalar(select(ConsentSettingModel).where(
        ConsentSettingModel.patient_id == patient_id,
        ConsentSettingModel.data_category == "Conversation history",
    ))
    consent.shared = False
    db.commit()
    assert client.get(f"/api/patient-memory/{patient_id}", headers=headers).status_code == 404
    assert db.scalar(select(AuditLogEntryModel.id).where(
        AuditLogEntryModel.actor_id == doctor_id
    )) is None


def test_only_doctors_can_read_and_question_doctor_id_is_rechecked(client, db):
    doctor, patient_user, patient_id, doctor_id = make_assigned_patient(client, db)
    assert client.get(
        f"/api/patient-memory/{patient_id}", headers=auth(patient_user["access_token"])
    ).status_code == 403

    other = signup(client, "other-doctor@example.com", "doctor")
    question = QuestionModel(
        author_id=db.get(PatientModel, patient_id).user_id,
        patient_id=patient_id,
        doctor_id=UUID(other["user"]["id"]),
        text="Question assigned elsewhere",
        status="answered",
        created_at=datetime(2026, 1, 1, tzinfo=UTC),
    )
    db.add(question)
    db.commit()
    response = client.get(
        f"/api/patient-memory/{patient_id}", headers=auth(doctor["access_token"])
    )
    assert response.status_code == 200
    assert response.json()["messages"] == []
    assert response.json()["doctor_id"] == str(doctor_id)


def test_authorized_empty_thread_is_audited(client, db):
    doctor, _patient_user, patient_id, doctor_id = make_assigned_patient(client, db)
    response = client.get(
        f"/api/patient-memory/{patient_id}", headers=auth(doctor["access_token"])
    )
    assert response.status_code == 200
    assert response.json()["messages"] == []
    assert response.json()["updated_at"] is None
    assert db.scalar(select(AuditLogEntryModel.id).where(
        AuditLogEntryModel.actor_id == doctor_id
    )) is not None


def test_missing_thread_returns_404_and_anonymous_access_returns_401(client):
    patient_id = uuid4()
    assert client.get(f"/api/patient-memory/{patient_id}").status_code == 401
    doctor = signup(client, "missing-thread-doctor@example.com", "doctor")
    assert client.get(
        f"/api/patient-memory/{patient_id}", headers=auth(doctor["access_token"])
    ).status_code == 404


def test_queue_and_evaluation_respect_role_and_current_consent(client, db):
    doctor, patient, patient_id, doctor_id = make_assigned_patient(client, db)
    doctor_headers = auth(doctor["access_token"])
    admin = create_admin(db, "review-admin@example.com", "a sufficiently long password")
    login = client.post("/api/auth/login", json={
        "email": admin.email, "password": "a sufficiently long password",
    })
    admin_headers = auth(login.json()["access_token"])

    db.add(QuestionModel(
        author_id=db.get(PatientModel, patient_id).user_id,
        patient_id=patient_id, doctor_id=doctor_id, text="A public coursework question", status="abstained",
    ))
    db.get(PatientModel, patient_id).profile = {"name": "Example name"}
    db.commit()
    doctor_queue = client.get("/api/dashboard/queue", headers=doctor_headers)
    assert doctor_queue.status_code == 200
    assert doctor_queue.json()[0]["text"] == "A public coursework question"
    assert doctor_queue.json()[0]["patient_name"] is None

    admin_queue = client.get("/api/dashboard/queue", headers=admin_headers)
    assert admin_queue.status_code == 200
    assert set(admin_queue.json()[0]) == {"id", "status", "created_at"}
    assert admin_queue.json()[0]["status"] == "abstained"
    assert client.get("/api/eval/status", headers=admin_headers).json() == {"run": None}
    assert client.get("/api/eval/status", headers=doctor_headers).status_code == 403

    revoked = client.put("/api/security/consents", headers=auth(patient["access_token"]), json={
        "patient_id": str(patient_id), "data_category": "Conversation history", "shared": False,
    })
    assert revoked.status_code == 200
    assert client.get("/api/dashboard/queue", headers=doctor_headers).json() == []
    assert client.get(f"/api/patient-memory/{patient_id}", headers=doctor_headers).status_code == 404
