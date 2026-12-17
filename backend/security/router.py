from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.auth.dependencies import require_roles
from backend.database import get_db
from backend.models import AuditLogEntryModel, ConsentSettingModel, UserModel
from backend.security.access import append_audit, get_patient
from shared.python.schemas import (
    AuditLogEntry,
    ConsentCategory,
    ConsentSetting,
    ConsentSettingUpdate,
    UserRole,
)

router = APIRouter(prefix="/api/security", tags=["security-consent"])


@router.get("/consents", response_model=list[ConsentSetting])
def list_consents(
    user: Annotated[UserModel, Depends(require_roles(UserRole.patient))],
    db: Annotated[Session, Depends(get_db)],
) -> list[ConsentSetting]:
    patient = get_patient(db, user)
    values = db.scalars(
        select(ConsentSettingModel)
        .where(
            ConsentSettingModel.patient_id == patient.id,
            ConsentSettingModel.data_category.in_(ConsentCategory),
        )
        .order_by(ConsentSettingModel.data_category)
    ).all()
    return [ConsentSetting.model_validate(value) for value in values]


@router.put("/consents", response_model=ConsentSetting)
def update_consent(
    payload: ConsentSettingUpdate,
    user: Annotated[UserModel, Depends(require_roles(UserRole.patient))],
    db: Annotated[Session, Depends(get_db)],
) -> ConsentSetting:
    patient = get_patient(db, user)
    if payload.patient_id != patient.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient profile not found")

    setting = db.scalar(
        select(ConsentSettingModel).where(
            ConsentSettingModel.patient_id == patient.id,
            ConsentSettingModel.data_category == payload.data_category.value,
        )
    )
    if setting is None:
        setting = ConsentSettingModel(
            patient_id=patient.id,
            data_category=payload.data_category.value,
            shared=False,
        )
        db.add(setting)
    setting.shared = payload.shared
    append_audit(db, user.id, f"consent.updated.{payload.data_category.value}", patient.id)
    db.commit()
    db.refresh(setting)
    return ConsentSetting.model_validate(setting)


@router.get("/audit-log", response_model=list[AuditLogEntry])
def audit_log(
    _user: Annotated[UserModel, Depends(require_roles(UserRole.admin))],
    db: Annotated[Session, Depends(get_db)],
) -> list[AuditLogEntry]:
    entries = db.scalars(
        select(AuditLogEntryModel).order_by(
            AuditLogEntryModel.timestamp.desc(), AuditLogEntryModel.id.desc()
        )
    ).all()
    return [AuditLogEntry.model_validate(entry) for entry in entries]
