from uuid import UUID, uuid4

from backend.auth.security import create_access_token
from backend.main import app
from backend.models import (
    AnswerFeedbackModel,
    AnswerModel,
    AnswerTriageModel,
    ConsentSettingModel,
    PatientModel,
    QuestionModel,
    UserModel,
)
from backend.rag_core.router import get_index_loader
from shared.python.schemas import ConsentCategory


def bearer(user):
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role, auth_version=user.auth_version)}"}


def test_account_archive_rejects_existing_session_and_restore_requires_a_fresh_one(client, db):
    admin = UserModel(email="admin-fixture@example.org", role="admin")
    doctor = UserModel(email="doctor-fixture@example.org", role="doctor")
    db.add_all([admin, doctor])
    db.commit()
    admin_auth = bearer(admin)
    stale_auth = bearer(doctor)
    assert client.post(f"/api/admin/users/{admin.id}/archive", headers=admin_auth).status_code == 409
    assert client.post(f"/api/admin/users/{doctor.id}/archive", headers=stale_auth).status_code == 403
    assert client.post(f"/api/admin/users/{doctor.id}/archive", headers=admin_auth).status_code == 204
    assert client.get("/api/auth/me", headers=stale_auth).status_code == 401
    assert client.patch(
        f"/api/admin/users/{doctor.id}/status", headers=admin_auth, json={"is_active": True},
    ).status_code == 204
    assert client.get("/api/auth/me", headers=stale_auth).status_code == 401
    db.refresh(doctor)
    assert doctor.archived_at is None
    assert client.get("/api/auth/me", headers=bearer(doctor)).status_code == 200


def test_doctor_owned_questions_and_consultation_note_crud(client, db, monkeypatch):
    doctor = UserModel(email="consult-doctor@example.org", role="doctor")
    stranger = UserModel(email="other-doctor@example.org", role="doctor")
    account = UserModel(email="consult-patient@example.org", role="patient")
    db.add_all([doctor, stranger, account])
    db.flush()
    patient = PatientModel(user_id=account.id, doctor_id=doctor.id)
    db.add(patient)
    db.flush()
    db.add_all([
        ConsentSettingModel(patient_id=patient.id, data_category=ConsentCategory.conversation, shared=True),
        ConsentSettingModel(patient_id=patient.id, data_category=ConsentCategory.consultation, shared=True),
    ])
    db.commit()

    class EmptyIndex:
        def search(self, _question, region_labels=()):
            assert not region_labels
            return []

    monkeypatch.setitem(app.dependency_overrides, get_index_loader, lambda: EmptyIndex)
    own_auth = bearer(doctor)
    result = client.post("/api/rag/questions", headers=own_auth, json={
        "request_id": str(uuid4()), "text": "What is a polygon?", "category": "Symptoms", "external_ok": True,
    })
    assert result.status_code == 201
    assert result.json()["question"]["patient_id"] is None
    assert result.json()["question"]["status"] == "abstained"
    assert client.get("/api/rag/questions", headers=bearer(account)).json() == []
    assert client.get(f"/api/patient-memory/{patient.id}", headers=own_auth).json()["messages"] == []
    assert client.get("/api/patient-memory/patients", headers=own_auth).json() == [
        {"patient_id": str(patient.id), "patient_name": None},
    ]
    assert client.get("/api/patient-memory/patients", headers=bearer(stranger)).json() == []

    notes = f"/api/patient-memory/{patient.id}/notes"
    assert client.get(notes, headers=bearer(stranger)).status_code == 404
    result = client.post(notes, headers=own_auth, json={"text": "  Initial coursework note  "})
    assert result.status_code == 201
    note_id = UUID(result.json()["id"])
    assert client.get(notes, headers=own_auth).json()["notes"][0]["text"] == "Initial coursework note"
    assert client.put(f"{notes}/{note_id}", headers=own_auth, json={"text": "Edited note"}).json()["text"] == "Edited note"
    assert client.delete(f"{notes}/{note_id}", headers=own_auth).status_code == 204
    assert client.get(notes, headers=own_auth).json()["notes"] == []
    assert client.put("/api/security/consents", headers=bearer(account), json={
        "patient_id": str(patient.id), "data_category": "Consultation notes", "shared": False,
    }).status_code == 200
    assert client.post(notes, headers=own_auth, json={"text": "Revoked"}).status_code == 404

def test_admin_triage_uses_metadata_and_survives_feedback_replacement(client, db):
    admin = UserModel(email="review-admin-fixture@example.org", role="admin")
    doctor = UserModel(email="review-doctor-fixture@example.org", role="doctor")
    db.add_all([admin, doctor])
    db.flush()
    item = QuestionModel(author_id=doctor.id, text="private coursework question", category="Symptoms", status="answered")
    db.add(item)
    db.flush()
    answer = AnswerModel(question_id=item.id, text="private coursework answer", sources=[{"title": "Worksheet"}])
    db.add(answer)
    db.flush()
    db.add(AnswerFeedbackModel(answer_id=answer.id, rating="helpful", accuracy_concern=True))
    db.commit()

    auth = bearer(admin)
    queue = client.get("/api/admin/reviews", headers=auth)
    assert queue.status_code == 200
    assert "private coursework" not in queue.text
    record = queue.json()["items"][0]
    assert record["sources"] == ["Worksheet"]
    assert record["accuracy_concern"] is True
    url = f"/api/admin/reviews/{answer.id}"
    assert client.put(url, headers=auth, json={"status": "correct", "version": record["version"]}).status_code == 422
    assert client.put(url, headers=auth, json={"status": "referred", "version": record["version"]}).status_code == 204
    assert client.put(url, headers=auth, json={"status": "resolved", "version": record["version"]}).status_code == 409
    queue = client.get("/api/admin/reviews", headers=auth, params={"offset": 25}).json()
    assert queue == {"items": [], "has_more": False}
    record = client.get("/api/admin/reviews", headers=auth).json()["items"][0]
    assert record["status"] == "referred"
    assert client.get("/api/admin/reviews", headers=bearer(doctor)).status_code == 403

    feedback = f"/api/rag/answers/{answer.id}/feedback"
    assert client.delete(feedback, headers=bearer(doctor)).status_code == 204
    assert db.get(AnswerTriageModel, answer.id).status == "referred"
    assert client.post(feedback, headers=bearer(doctor), json={"rating": "accuracy-concern"}).status_code == 201
    assert client.put(url, headers=auth, json={"status": "resolved", "version": record["version"]}).status_code == 409
    assert client.get("/api/admin/reviews", headers=auth).json()["items"][0]["status"] is None
    analytics = client.get("/api/admin/analytics", headers=auth).json()
    assert not {"correct", "reviewed"}.intersection(analytics)
    assert analytics["concerns_by_category"] == {"Symptoms": 1}
    assert analytics["concerns_by_source"] == {"Worksheet": 1}
