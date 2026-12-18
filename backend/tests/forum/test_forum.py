from __future__ import annotations

from uuid import uuid4

from backend.auth.security import create_access_token
from backend.models import UserModel


def identity(db, role: str, name: str) -> dict[str, str]:
    user = UserModel(id=uuid4(), email=f"{name}@example.test", role=role)
    db.add(user)
    db.commit()
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role)}"}


def test_topic_reply_crud_visibility_and_search(client, db):
    patient = identity(db, "patient", "forum-patient")
    other = identity(db, "doctor", "forum-doctor")
    topic = client.post("/api/forum/topics", headers=patient, json={
        "category": "Evidence", "title": "  Preparing for a visit  ", "body": "Questions can be written down first.",
    })
    assert topic.status_code == 201, topic.text
    topic_id = topic.json()["id"]
    assert topic.json()["title"] == "Preparing for a visit"

    reply = client.post(f"/api/forum/topics/{topic_id}/replies", headers=other, json={"body": "That helps me too."})
    assert reply.status_code == 201, reply.text
    reply_id = reply.json()["id"]
    assert len(client.get("/api/forum/topics", headers=patient, params={"q": "visit"}).json()["items"]) == 1
    assert len(client.get(f"/api/forum/topics/{topic_id}", headers=patient).json()["replies"]) == 1

    assert client.patch(f"/api/forum/topics/{topic_id}", headers=other, json={"title": "Changed"}).status_code == 404
    assert client.patch(f"/api/forum/replies/{reply_id}", headers=patient, json={"body": "Changed"}).status_code == 404
    assert client.patch(f"/api/forum/replies/{reply_id}", headers=other, json={"body": "  Updated reply  "}).json()["body"] == "Updated reply"
    assert client.patch(f"/api/forum/topics/{topic_id}", headers=patient, json={"title": "Updated topic"}).json()["title"] == "Updated topic"

    assert client.delete(f"/api/forum/replies/{reply_id}", headers=other).status_code == 204
    assert client.delete(f"/api/forum/topics/{topic_id}", headers=patient).status_code == 204
    assert client.get(f"/api/forum/topics/{topic_id}", headers=other).status_code == 404
    assert client.post("/api/forum/topics", json={"category": "Evidence", "title": "x", "body": "y"}).status_code == 401


def test_reports_moderation_and_metadata_audit(client, db):
    patient = identity(db, "patient", "forum-reporter")
    doctor = identity(db, "doctor", "forum-author")
    admin = identity(db, "admin", "forum-admin")
    topic = client.post("/api/forum/topics", headers=doctor, json={
        "category": "Treatments", "title": "General discussion", "body": "A general educational conversation.",
    }).json()
    topic_id = topic["id"]
    report = client.post(f"/api/forum/topics/{topic_id}/reports", headers=patient, json={
        "reason": "Unsafe advice", "details": "Please review this discussion.",
    })
    assert report.status_code == 201, report.text
    assert client.get("/api/forum/reports", headers=doctor).status_code == 403

    reports = client.get("/api/forum/reports", headers=admin, params={"status": "open"})
    assert reports.json()["items"][0]["topic_title"] == topic["title"]
    assert reports.status_code == 200
    report_id = reports.json()["items"][0]["id"]
    assert client.patch(f"/api/forum/reports/{report_id}", headers=admin, json={"status": "resolved"}).json()["status"] == "resolved"

    hidden = client.patch(f"/api/forum/topics/{topic_id}/moderation", headers=admin, json={"hidden": True})
    assert hidden.status_code == 200 and hidden.json()["hidden"] is True
    assert client.get(f"/api/forum/topics/{topic_id}", headers=patient).status_code == 404
    assert client.get(f"/api/forum/topics/{topic_id}", headers=admin).status_code == 200
    assert client.get("/api/forum/topics", headers=patient).json()["items"] == []
    restored = client.patch(f"/api/forum/topics/{topic_id}/moderation", headers=admin, json={"hidden": False})
    assert restored.status_code == 200 and restored.json()["hidden"] is False
    assert client.get(f"/api/forum/topics/{topic_id}", headers=patient).status_code == 200

    from sqlalchemy import select

    from backend.models import AuditLogEntryModel

    events = db.scalars(select(AuditLogEntryModel).where(AuditLogEntryModel.action.like("forum.%"))).all()
    assert {entry.action for entry in events} >= {
        "forum.topic.create", "forum.report.create", "forum.report.resolved", "forum.topic.hide", "forum.topic.restore",
    }
    assert all(entry.target_id is not None for entry in events)
