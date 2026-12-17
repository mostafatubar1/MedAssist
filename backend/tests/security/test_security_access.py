from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select

from backend.auth.setup import create_admin
from backend.models import (
    AuditLogEntryModel,
    ConsentSettingModel,
    PatientModel,
    UserModel,
)
from backend.security import router as security_router
from backend.security.access import (
    append_audit,
    doctor_can_view_patient,
    get_patient,
    patient_has_consent,
)
from backend.tests.conftest import register_verified


def register(client, email, role="patient"):
    response = register_verified(client, {
        "email": email,
        "password": "a sufficiently long password",
        "role": role,
    })
    return response.json()


def auth(token):
    return {"Authorization": f"Bearer {token}"}


def test_consent_update_is_profile_scoped_and_audited(client, db):
    patient = register(client, "patient@example.com")
    foreign = register(client, "foreign@example.com")
    patient_id = UUID(patient["user"]["patient_id"])
    initial = client.get("/api/security/consents", headers=auth(patient["access_token"]))
    assert initial.status_code == 200
    consent = next(item for item in initial.json() if item["data_category"] == "Conversation history")
    assert consent["shared"] is False

    denied = client.put("/api/security/consents", headers=auth(patient["access_token"]), json={
        "patient_id": foreign["user"]["patient_id"],
        "data_category": "Conversation history",
        "shared": True,
    })
    assert denied.status_code == 404
    assert db.get(ConsentSettingModel, UUID(consent["id"])).shared is False

    saved = client.put("/api/security/consents", headers=auth(patient["access_token"]), json={
        "patient_id": str(patient_id), "data_category": "Conversation history", "shared": True
    })
    assert saved.status_code == 200
    assert saved.json()["shared"] is True
    entry = db.scalar(select(AuditLogEntryModel).where(AuditLogEntryModel.actor_id == UUID(patient["user"]["id"])))
    assert entry.action == "consent.updated.Conversation history"
    assert entry.target_id == patient_id
    assert "question" not in entry.action and "profile" not in entry.action


def test_consent_endpoint_roles_and_metadata_audit_are_restricted(client, db):
    doctor = register(client, "doctor@example.com", "doctor")
    patient = register(client, "patient@example.com")
    assert client.get("/api/security/consents", headers=auth(doctor["access_token"])).status_code == 403
    assert client.get("/api/security/audit-log", headers=auth(patient["access_token"])).status_code == 403
    assert client.get("/api/security/audit-log", headers=auth(doctor["access_token"])).status_code == 403

    admin = create_admin(db, "admin@example.com", "a sufficiently long password")
    admin_login = client.post("/api/auth/login", json={
        "email": admin.email, "password": "a sufficiently long password"
    })
    log = client.get("/api/security/audit-log", headers=auth(admin_login.json()["access_token"]))
    assert log.status_code == 200
    assert all("text" not in row and "content" not in row for row in log.json())


def test_current_consents_still_load_with_a_retired_category(client, db):
    patient = register(client, "patient@example.com")
    db.add(ConsentSettingModel(
        patient_id=UUID(patient["user"]["patient_id"]), data_category="Retired category", shared=True,
    ))
    db.commit()
    response = client.get("/api/security/consents", headers=auth(patient["access_token"]))
    assert response.status_code == 200
    assert {row["data_category"] for row in response.json()} == {
        "Conversation history", "Body map reports", "Profile information", "Consultation notes",
    }


def test_patient_and_doctor_sql_predicates_follow_assignment_and_consent(db):
    doctor = UserModel(email="doctor@example.com", role="doctor")
    patient_user = UserModel(email="patient@example.com", role="patient")
    db.add_all([doctor, patient_user])
    db.flush()
    patient = PatientModel(user_id=patient_user.id, doctor_id=doctor.id, profile={})
    db.add(patient)
    db.flush()
    denied = db.scalar(select(PatientModel).where(
        PatientModel.id == patient.id,
        doctor_can_view_patient(doctor.id),
    ))
    assert denied is None
    db.add(ConsentSettingModel(
        patient_id=patient.id, data_category="Conversation history", shared=True
    ))
    db.flush()
    assert db.scalar(select(PatientModel).where(
        PatientModel.id == patient.id,
        doctor_can_view_patient(doctor.id),
    )) is not None
    assert db.scalar(select(PatientModel).where(
        PatientModel.id == patient.id,
        patient_has_consent("Profile information"),
    )) is None
    db.add(ConsentSettingModel(patient_id=patient.id, data_category="Profile information", shared=True))
    db.flush()
    assert db.scalar(select(PatientModel).where(
        PatientModel.id == patient.id,
        patient_has_consent("Profile information"),
    )) is not None
    assert get_patient(db, patient_user).id == patient.id


def test_append_audit_hash_links_metadata_without_committing(db):
    actor = UserModel(email="patient@example.com", role="patient")
    db.add(actor)
    db.flush()
    first = append_audit(db, actor.id, "consent.updated", None)
    db.flush()
    second = append_audit(db, actor.id, "patient.accessed", None)
    assert second.prev_hash == first.hash
    assert len(first.hash) == 64
    db.rollback()
    assert db.scalar(select(AuditLogEntryModel.id)) is None


def test_consent_remains_unchanged_when_audit_fails(client, monkeypatch):
    patient = register(client, "patient@example.com")
    headers = auth(patient["access_token"])
    before = client.get("/api/security/consents", headers=headers).json()

    def unavailable(*_args):
        raise HTTPException(status_code=503, detail="Audit unavailable")

    monkeypatch.setattr(security_router, "append_audit", unavailable)
    failed = client.put("/api/security/consents", headers=headers, json={
        "patient_id": patient["user"]["patient_id"],
        "data_category": "Conversation history",
        "shared": True,
    })
    assert failed.status_code == 503
    assert client.get("/api/security/consents", headers=headers).json() == before


def test_overlapping_sqlite_audit_writes_use_one_chain(client, db):
    patient = register(client, "patient@example.com")
    headers = auth(patient["access_token"])

    def save(category):
        return client.put("/api/security/consents", headers=headers, json={
            "patient_id": patient["user"]["patient_id"], "data_category": category, "shared": True,
        }).status_code

    with ThreadPoolExecutor(max_workers=2) as workers:
        assert list(workers.map(save, ["Conversation history", "Profile information"])) == [200, 200]
    first, second = db.scalars(select(AuditLogEntryModel).order_by(AuditLogEntryModel.timestamp)).all()
    assert first.prev_hash is None
    assert second.prev_hash == first.hash
