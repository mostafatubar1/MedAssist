from __future__ import annotations

import base64
import hashlib
import hmac
from datetime import UTC, datetime, timedelta
from uuid import UUID

import jwt
from pwdlib import PasswordHash

from backend.config import JWT_ALGORITHM, JWT_EXPIRE_MINUTES, JWT_SECRET

password_hash = PasswordHash.recommended()
PBKDF2_ITERATIONS = 310_000


def hash_password(password: str) -> str:
    return password_hash.hash(password)


def verify_password(password: str, encoded: str) -> bool:
    if encoded.startswith("$argon2"):
        try:
            verified, _replacement = password_hash.verify_and_update(password, encoded)
            return verified
        except (ValueError, TypeError):
            return False
    return _verify_legacy_pbkdf2(password, encoded)


def verify_and_rehash(password: str, encoded: str) -> tuple[bool, str | None]:
    """Verify Argon2 credentials and upgrade the legacy PBKDF2 format on login."""
    if encoded.startswith("$argon2"):
        try:
            return password_hash.verify_and_update(password, encoded)
        except (ValueError, TypeError):
            return False, None
    valid = _verify_legacy_pbkdf2(password, encoded)
    return (valid, hash_password(password) if valid else None)


def _verify_legacy_pbkdf2(password: str, encoded: str) -> bool:
    try:
        algorithm, iterations, salt_b64, digest_b64 = encoded.split("$", 3)
        if algorithm != "pbkdf2_sha256":
            return False
        salt = base64.b64decode(salt_b64, validate=True)
        expected = base64.b64decode(digest_b64, validate=True)
        count = int(iterations)
        if count < 1 or count > 2_000_000 or len(salt) < 8 or len(expected) != 32:
            return False
        actual = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, count)
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


def create_access_token(user_id: UUID, role: str, *, auth_version: int = 0) -> str:
    if len(JWT_SECRET.encode()) < 32 or JWT_EXPIRE_MINUTES <= 0:
        raise RuntimeError("JWT signing configuration is invalid")
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "role": role,
        "ver": auth_version,
        "iat": now,
        "exp": now + timedelta(minutes=JWT_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def decode_access_token(token: str) -> dict:
    if len(JWT_SECRET.encode()) < 32:
        raise jwt.InvalidTokenError("Invalid signing configuration")
    payload = jwt.decode(
        token,
        JWT_SECRET,
        algorithms=["HS256"],
        options={"require": ["sub", "exp"]},
    )
    if not isinstance(payload.get("sub"), str):
        raise jwt.InvalidTokenError("Invalid subject")
    return payload
