from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, StringConstraints
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from backend.auth.dependencies import require_roles
from backend.database import get_db
from backend.ehr import fhir
from backend.models import AnswerModel, ConsultationNoteModel, PatientModel, QuestionModel, UserModel
from backend.security.access import append_audit, doctor_can_view_patient, patient_has_consent
from shared.python.schemas import ConsentCategory, Record, RequestBody, UserRole, UtcTimestamp

router = APIRouter(prefix="/api/patient-memory", tags=["consultations"])
Doctor = Annotated[UserModel, Depends(require_roles(UserRole.doctor))]
DB = Annotated[Session, Depends(get_db)]


class NoteWrite(RequestBody):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1800)]
    answer_id: UUID | None = None


class Note(Record):
    id: UUID
    text: str
    answer_id: UUID | None
    created_at: UtcTimestamp
    updated_at: UtcTimestamp
    ehr_document_id: str | None
    export_started: bool


class Notes(BaseModel):
    notes: list[Note]
    ehr_configured: bool


class ExportConfirmation(RequestBody):
    confirm: Literal[True]
    chart_id: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9.-]{1,64}$")] | None = None


def _authorized(db: Session, doctor_id: UUID, patient_id: UUID) -> None:
    if db.scalar(select(PatientModel.id).where(
        PatientModel.id == patient_id,
        doctor_can_view_patient(doctor_id),
        patient_has_consent(ConsentCategory.consultation),
    )) is None:
        raise HTTPException(404, "Consultation notes require current assignment and patient sharing.")


def _answer(db: Session, answer_id: UUID | None, doctor_id: UUID, patient_id: UUID) -> None:
    if answer_id and db.scalar(select(AnswerModel.id).join(QuestionModel).where(
        AnswerModel.id == answer_id, QuestionModel.patient_id == patient_id, QuestionModel.doctor_id == doctor_id,
    )) is None:
        raise HTTPException(404, "Shared answer not found.")


def _owned(db: Session, doctor_id: UUID, patient_id: UUID, note_id: UUID) -> ConsultationNoteModel:
    _authorized(db, doctor_id, patient_id)
    note = db.scalar(select(ConsultationNoteModel).where(
        ConsultationNoteModel.id == note_id,
        ConsultationNoteModel.patient_id == patient_id,
        ConsultationNoteModel.author_id == doctor_id,
    ).with_for_update())
    if note is None:
        raise HTTPException(404, "Note not found.")
    return note


@router.get("/{patient_id}/notes")
def list_notes(patient_id: UUID, user: Doctor, db: DB) -> Notes:
    _authorized(db, user.id, patient_id)
    rows = db.scalars(select(ConsultationNoteModel).where(
        ConsultationNoteModel.patient_id == patient_id, ConsultationNoteModel.author_id == user.id,
    ).order_by(ConsultationNoteModel.created_at.desc()))
    return Notes(notes=[Note.model_validate(row) for row in rows], ehr_configured=fhir.configured(patient_id))


@router.post("/{patient_id}/notes", status_code=201)
def create_note(patient_id: UUID, body: NoteWrite, user: Doctor, db: DB) -> Note:
    append_audit(db, user.id, "consultation.note.created", patient_id)
    _authorized(db, user.id, patient_id)
    _answer(db, body.answer_id, user.id, patient_id)
    row = ConsultationNoteModel(patient_id=patient_id, author_id=user.id, **body.model_dump())
    db.add(row)
    db.commit()
    return Note.model_validate(row)


@router.put("/{patient_id}/notes/{note_id}")
def edit_note(patient_id: UUID, note_id: UUID, body: NoteWrite, user: Doctor, db: DB) -> Note:
    append_audit(db, user.id, "consultation.note.updated", note_id)
    row = _owned(db, user.id, patient_id, note_id)
    if row.export_started:
        raise HTTPException(409, "This note is locked for FHIR delivery.")
    _answer(db, body.answer_id, user.id, patient_id)
    row.text = body.text
    row.answer_id = body.answer_id
    db.commit()
    return Note.model_validate(row)


@router.delete("/{patient_id}/notes/{note_id}", status_code=204)
def delete_note(patient_id: UUID, note_id: UUID, user: Doctor, db: DB):
    append_audit(db, user.id, "consultation.note.deleted", note_id)
    row = _owned(db, user.id, patient_id, note_id)
    if row.export_started:
        raise HTTPException(409, "This note is locked for FHIR delivery.")
    db.delete(row)
    db.commit()


@router.get("/{patient_id}/chart")
def get_chart(patient_id: UUID, user: Doctor, db: DB) -> dict[str, str]:
    _authorized(db, user.id, patient_id)
    chart = fhir.read_chart(patient_id)
    append_audit(db, user.id, "consultation.chart.read", patient_id)
    db.commit()
    return chart


@router.post("/{patient_id}/notes/{note_id}/export")
def export_note(patient_id: UUID, note_id: UUID, body: ExportConfirmation, user: Doctor, db: DB) -> Note:
    _authorized(db, user.id, patient_id)
    chart = fhir.read_chart(patient_id)
    if body.chart_id is not None and body.chart_id != chart["id"]:
        raise HTTPException(409, "The linked chart changed. Verify the chart and confirm again.")
    append_audit(db, user.id, "consultation.note.export_requested", note_id)
    row = _owned(db, user.id, patient_id, note_id)
    if row.ehr_document_id:
        db.commit()
        return Note.model_validate(row)
    db.execute(update(ConsultationNoteModel).where(ConsultationNoteModel.id == note_id).values(export_started=True))
    db.commit()
    # The FHIR conditional create retries against the same immutable note identifier.
    _authorized(db, user.id, patient_id)
    document_id = fhir.export_note(row, chart["id"])
    row.ehr_document_id = document_id
    append_audit(db, user.id, "consultation.note.export_confirmed", note_id)
    db.commit()
    return Note.model_validate(row)
