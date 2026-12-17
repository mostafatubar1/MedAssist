from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.auth.dependencies import require_roles
from backend.database import get_db
from backend.models import AnswerModel, PatientModel, QuestionModel, UserModel
from backend.security.access import append_audit, doctor_can_view_patient, patient_has_consent
from shared.python.schemas import ConsentCategory, ConversationMessage, PatientThread, PatientThreadSummary, UserRole

router = APIRouter(prefix="/api/patient-memory", tags=["patient-memory"])


@router.get("/patients")
def list_shared_patients(
    user: Annotated[UserModel, Depends(require_roles(UserRole.doctor))],
    db: Annotated[Session, Depends(get_db)],
) -> list[PatientThreadSummary]:
    rows = db.execute(
        select(PatientModel.id, PatientModel.profile, patient_has_consent(ConsentCategory.profile))
        .where(doctor_can_view_patient(user.id))
        .order_by(PatientModel.created_at.desc(), PatientModel.id)
    )
    result = []
    for patient_id, profile, shared_profile in rows:
        name = profile.get("name") if shared_profile and isinstance(profile, dict) else None
        result.append(PatientThreadSummary(patient_id=patient_id, patient_name=name if isinstance(name, str) else None))
    append_audit(db, user.id, "patient_memory.patients.read", None)
    db.commit()
    return result


@router.get(
    "/{patient_id}",
    response_model=PatientThread,
    responses={404: {"description": "Patient thread not found"}},
)
def get_memory(
    patient_id: UUID,
    user: Annotated[UserModel, Depends(require_roles(UserRole.doctor))],
    db: Annotated[Session, Depends(get_db)],
) -> PatientThread:
    """Return one assigned, consented patient's Q&A as a read-only projection."""
    patient = db.scalar(
        select(PatientModel).where(
            PatientModel.id == patient_id,
            doctor_can_view_patient(user.id),
        )
    )
    if patient is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient thread not found")

    rows = db.execute(
        select(QuestionModel, AnswerModel)
        .join(PatientModel, QuestionModel.patient_id == PatientModel.id)
        .outerjoin(AnswerModel, AnswerModel.question_id == QuestionModel.id)
        .where(
            QuestionModel.patient_id == patient.id,
            QuestionModel.doctor_id == user.id,
            doctor_can_view_patient(user.id),
        )
        .order_by(QuestionModel.created_at, QuestionModel.id)
    ).all()

    messages: list[ConversationMessage] = []
    for question, answer in rows:
        messages.append(ConversationMessage(
            role="patient",
            content=question.text,
            timestamp=question.created_at,
            has_reference=False,
        ))
        if answer is not None:
            messages.append(ConversationMessage(
                role="assistant",
                content=answer.text,
                timestamp=answer.created_at,
                # Historical source snapshots remain available only as a marker.
                has_reference=bool(answer.sources),
                answer_id=answer.id,
            ))

    messages.sort(key=lambda message: message.timestamp)
    updated_at = messages[-1].timestamp if messages else None

    result = PatientThread(
        patient_id=patient.id,
        doctor_id=user.id,
        updated_at=updated_at,
        messages=messages,
    )
    append_audit(db, user.id, "patient_memory.read", patient.id)
    db.commit()
    return result
