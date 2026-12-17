from __future__ import annotations

from email import policy
from email.parser import BytesParser
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from uuid import UUID

from backend.auth.setup import create_admin
from backend.models import UserModel


def _latest_mailbox_token(mailbox: Path, name: str = "token") -> str:
    messages = sorted(mailbox.glob("*.eml"), key=lambda path: path.stat().st_mtime_ns)
    assert messages, "expected the local auth mailer to deliver an .eml message"
    message = BytesParser(policy=policy.default).parsebytes(messages[-1].read_bytes())
    body = message.get_body(preferencelist=("plain",)).get_content()
    for word in body.split():
        if word.startswith("http"):
            query = parse_qs(urlparse(word).query)
            return query[name][0]
    raise AssertionError("auth email did not contain its action token")


def test_signup_requires_email_verification_before_login(client, monkeypatch, tmp_path):
    monkeypatch.setenv("AUTH_EMAIL_MODE", "local")
    monkeypatch.setenv("AUTH_MAILBOX_DIR", str(tmp_path))
    response = client.post("/api/auth/signup", json={
        "email": "new@example.com",
        "password": "a sufficiently long password",
        "role": "patient",
    })
    assert response.status_code == 202
    assert "access_token" not in response.json()
    assert client.post("/api/auth/login", json={
        "email": "new@example.com", "password": "a sufficiently long password"
    }).status_code == 403

    token = _latest_mailbox_token(tmp_path)
    verified = client.post("/api/auth/verify-email", json={"token": token})
    assert verified.status_code == 200
    assert client.post("/api/auth/verify-email", json={"token": token}).status_code == 400
    assert client.post("/api/auth/login", json={
        "email": "new@example.com", "password": "a sufficiently long password"
    }).status_code == 200


def test_password_reset_invalidates_existing_access_tokens(client, monkeypatch, tmp_path):
    monkeypatch.setenv("AUTH_EMAIL_MODE", "local")
    monkeypatch.setenv("AUTH_MAILBOX_DIR", str(tmp_path))
    client.post("/api/auth/signup", json={
        "email": "reset@example.com",
        "password": "original password long",
        "role": "doctor",
    })
    verify_token = _latest_mailbox_token(tmp_path)
    assert client.post("/api/auth/verify-email", json={"token": verify_token}).status_code == 200
    login = client.post("/api/auth/login", json={
        "email": "reset@example.com", "password": "original password long"
    })
    old_access_token = login.json()["access_token"]

    assert client.post("/api/auth/password-reset/request", json={"email": "reset@example.com"}).status_code == 202
    reset_token = _latest_mailbox_token(tmp_path)
    response = client.post("/api/auth/password-reset/confirm", json={
        "token": reset_token, "new_password": "replacement password long"
    })
    assert response.status_code == 200
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {old_access_token}"}).status_code == 401
    assert client.post("/api/auth/login", json={
        "email": "reset@example.com", "password": "original password long"
    }).status_code == 401
    assert client.post("/api/auth/login", json={
        "email": "reset@example.com", "password": "replacement password long"
    }).status_code == 200


def test_admin_invitation_controls_registration_role_and_suspension(client, db, monkeypatch, tmp_path):
    monkeypatch.setenv("AUTH_EMAIL_MODE", "local")
    monkeypatch.setenv("AUTH_MAILBOX_DIR", str(tmp_path))
    admin = create_admin(db, "admin@example.com", "a sufficiently long password")
    admin_login = client.post("/api/auth/login", json={
        "email": admin.email, "password": "a sufficiently long password"
    })
    headers = {"Authorization": f"Bearer {admin_login.json()['access_token']}"}

    invite = client.post("/api/auth/invitations", headers=headers, json={
        "email": "new-admin@example.com", "role": "admin"
    })
    assert invite.status_code == 202
    invite_token = _latest_mailbox_token(tmp_path, "invite")
    signup = client.post("/api/auth/signup", json={
        "email": "new-admin@example.com",
        "password": "a sufficiently long password",
        "role": "patient",
        "invite_token": invite_token,
    })
    assert signup.status_code == 201
    assert signup.json()["user"]["role"] == "admin"
    assert client.post("/api/auth/signup", json={
        "email": "self-admin@example.com", "password": "a sufficiently long password", "role": "admin"
    }).status_code == 403

    new_admin_id = UUID(signup.json()["user"]["id"])
    new_admin = db.get(UserModel, new_admin_id)
    new_admin.is_active = False
    db.commit()
    assert client.get(
        "/api/auth/me", headers={"Authorization": f"Bearer {signup.json()['access_token']}"}
    ).status_code == 401
