from __future__ import annotations

import base64
import hashlib
import os
from uuid import UUID

import jwt
from sqlalchemy import select

from backend.models import ConsentSettingModel, UserCredentialModel, UserModel
from backend.tests.conftest import register_verified


def signup(client, email="patient@example.com", role="patient"):
    return register_verified(client, {
        "email": email,
        "password": "a sufficiently long password",
        "role": role,
    })


def test_signup_identity_contains_separate_patient_id_and_role_menu(client, db):
    response = signup(client)
    assert response.status_code == 200, response.text
    user = response.json()["user"]
    assert UUID(user["id"])
    assert UUID(user["patient_id"])
    assert user["patient_id"] != user["id"]
    assert {item["path"] for item in user["menu"]} == {
        "/patient/chat", "/patient/forum", "/patient/consent", "/patient/body-map"
    }
    consents = db.scalars(select(ConsentSettingModel).where(
        ConsentSettingModel.patient_id == UUID(user["patient_id"])
    )).all()
    assert len(consents) == 4
    assert all(item.shared is False for item in consents)


def test_me_uses_database_role_even_if_token_claim_is_stale(client, db):
    response = signup(client)
    identity = response.json()["user"]
    user = db.get(UserModel, UUID(identity["id"]))
    user.role = "doctor"
    db.commit()
    token = response.json()["access_token"]
    restored = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert restored.status_code == 200
    assert restored.json()["role"] == "doctor"
    assert {item["path"] for item in restored.json()["menu"]} == {
        "/doctor/dashboard", "/doctor/chat", "/doctor/forum", "/doctor/questions"
    }


def test_me_rejects_token_without_subject_and_admin_signup(client):
    from backend.config import JWT_SECRET

    token = jwt.encode({"exp": 2_000_000_000}, JWT_SECRET, algorithm="HS256")
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401
    assert client.post("/api/auth/signup", json={
        "email": "admin@example.com", "password": "long enough password", "role": "admin"
    }).status_code == 403


def test_legacy_credential_is_rehashed_after_successful_login(client, db):
    response = signup(client)
    identity = response.json()["user"]
    user_id = UUID(identity["id"])
    salt = os.urandom(16)
    password = "a sufficiently long password"
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 120_000)
    db.get(UserCredentialModel, user_id).password_hash = (
        f"pbkdf2_sha256$120000${base64.b64encode(salt).decode()}${base64.b64encode(digest).decode()}"
    )
    db.commit()

    login = client.post("/api/auth/login", json={"email": identity["email"], "password": password})
    assert login.status_code == 200
    assert db.get(UserCredentialModel, user_id).password_hash.startswith("$argon2")


def test_patient_signup_race_returns_conflict_for_unique_collision(client):
    first = signup(client, "race@example.com")
    second = client.post("/api/auth/signup", json={
        "email": "race@example.com", "password": "a sufficiently long password", "role": "patient"
    })
    assert first.status_code == 200
    assert second.status_code == 409
