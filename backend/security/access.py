from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime
from uuid import UUID, uuid4

from fastapi import HTTPException, status
from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from backend.models import (
    AuditLogEntryModel,
    ConsentSettingModel,
    PatientModel,
    UserModel,
)
from shared.python.schemas import ConsentCategory


def get_patient(db: Session, user: UserModel) -> PatientModel:
    patient = db.scalar(select(PatientModel).where(PatientModel.user_id == user.id))
    if patient is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This patient account has no linked patient profile.",
        )
    return patient


def doctor_can_view_patient(doctor_id: UUID):
    """SQL predicate for assigned patients with current conversation consent."""
    return (PatientModel.doctor_id == doctor_id) & patient_has_consent(ConsentCategory.conversation)


def patient_has_consent(category: str):
    return exists(
        select(ConsentSettingModel.id)
        .where(
            ConsentSettingModel.patient_id == PatientModel.id,
            ConsentSettingModel.data_category == category,
            ConsentSettingModel.shared.is_(True),
        )
        .correlate(PatientModel)
    )


def shared_patient_name(profile: dict, directory_label: str | None, allowed: bool) -> str | None:
    if not allowed:
        return None
    name = profile.get("name") if isinstance(profile, dict) else None
    return (name.strip() if isinstance(name, str) else "") or directory_label or None


def append_audit(db: Session, actor_id: UUID, action: str, target_id: UUID | None) -> AuditLogEntryModel:
    """Append metadata-only hash-linked audit entry; caller owns transaction/commit."""
    connection = db.connection()
    if connection.dialect.name == "sqlite" and not connection.connection.driver_connection.in_transaction:
        # SQLite's default driver starts a transaction on the first write. Acquire
        # the write lock before reading the predecessor to serialize audit appends.
        connection.exec_driver_sql("BEGIN IMMEDIATE")
    db.flush()
    previous = db.scalar(
        select(AuditLogEntryModel).order_by(
            AuditLogEntryModel.timestamp.desc(), AuditLogEntryModel.id.desc()
        ).limit(1)
    )
    previous_hash = previous.hash if previous else None
    timestamp = datetime.now(UTC)
    event = {
        "actor_id": str(actor_id),
        "action": action,
        "target_id": str(target_id) if target_id else None,
        "timestamp": timestamp.isoformat(),
        "prev_hash": previous_hash,
    }
    digest = hashlib.sha256(
        json.dumps(event, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()
    entry = AuditLogEntryModel(
        id=uuid4(),
        actor_id=actor_id,
        action=action,
        target_id=target_id,
        timestamp=timestamp,
        prev_hash=previous_hash,
        hash=digest,
    )
    db.add(entry)
    return entry
