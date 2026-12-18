from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.auth.dependencies import require_roles
from backend.database import get_db
from backend.models import PatientModel, QuestionModel, UserModel
from backend.rag_core.router import reconcile_pending
from backend.security.access import append_audit, doctor_can_view_patient, patient_has_consent, shared_patient_name
from shared.python.schemas import AdminQueueItem, ConsentCategory, DoctorQueueItem, UserRole

router = APIRouter(prefix="/api/dashboard", tags=["triage-dashboard"])


@router.get("/queue")
def queue(
    user: Annotated[UserModel, Depends(require_roles(UserRole.doctor, UserRole.admin))],
    db: Annotated[Session, Depends(get_db)],
) -> list[DoctorQueueItem | AdminQueueItem]:
    reconcile_pending(db)
    question_order = (QuestionModel.created_at.desc(), QuestionModel.id.desc())
    if user.role == UserRole.admin:
        rows = db.execute(
            select(QuestionModel.id, QuestionModel.status, QuestionModel.created_at).order_by(*question_order)
        ).mappings()
        return [AdminQueueItem.model_validate(row) for row in rows]

    rows = db.execute(
        select(QuestionModel, PatientModel.profile, UserModel.display_name, patient_has_consent(ConsentCategory.profile))
        .join(PatientModel, QuestionModel.patient_id == PatientModel.id)
        .join(UserModel, PatientModel.user_id == UserModel.id)
        .where(QuestionModel.doctor_id == user.id, doctor_can_view_patient(user.id))
        .order_by(*question_order)
    )
    result = []
    for question, profile, label, shared_profile in rows:
        result.append(DoctorQueueItem(
            id=question.id, patient_id=question.patient_id, text=question.text,
            patient_name=shared_patient_name(profile, label, shared_profile),
            status=question.status, created_at=question.created_at,
        ))
    append_audit(db, user.id, "dashboard.queue.read", None)
    db.commit()
    return result
