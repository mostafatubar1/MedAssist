from collections import Counter
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, StrictBool, StringConstraints
from sqlalchemy import Date, cast, func, select, update
from sqlalchemy.orm import Session

from backend.auth.dependencies import require_roles
from backend.database import get_db
from backend.models import (
    AnswerFeedbackModel,
    AnswerModel,
    AnswerTriageModel,
    PatientModel,
    QuestionModel,
    SystemSettingsModel,
    UserModel,
)
from backend.rag_core.router import reconcile_pending
from backend.security.access import append_audit
from shared.python.schemas import RequestBody, UserRole, UtcTimestamp

router = APIRouter(prefix="/api/admin", tags=["administration"])
Admin = Annotated[UserModel, Depends(require_roles(UserRole.admin))]
DB = Annotated[Session, Depends(get_db)]


class DirectoryUser(BaseModel):
    id: UUID
    email: str
    role: UserRole
    is_active: bool
    email_verified: bool
    display_name: str | None
    archived_at: UtcTimestamp | None
    patient_id: UUID | None
    doctor_id: UUID | None


class Assignment(RequestBody):
    doctor_id: UUID | None


class UserStatus(RequestBody):
    is_active: StrictBool


class UserLabel(RequestBody):
    display_name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)]


class Settings(RequestBody):
    registration_open: StrictBool
    forum_posting: StrictBool


class Review(RequestBody):
    status: Literal["referred", "resolved"]
    version: UUID


class ReviewItem(BaseModel):
    answer_id: UUID
    question_id: UUID
    category: str | None
    created_at: UtcTimestamp
    status: str | None
    version: UUID
    updated_at: UtcTimestamp | None
    rating: str
    accuracy_concern: bool
    sources: list[str]
    passage_ids: list[str]


class ReviewPage(BaseModel):
    items: list[ReviewItem]
    has_more: bool


class Analytics(BaseModel):
    since: UtcTimestamp
    until: UtcTimestamp
    active_submitters: int
    questions: int
    answered: int
    helpful: int
    not_helpful: int
    accuracy_concerns: int
    daily: list[dict[str, str | int]]
    concerns_by_category: dict[str, int]
    concerns_by_source: dict[str, int]


@router.get("/users")
def list_users(_admin: Admin, db: DB) -> list[DirectoryUser]:
    rows = db.execute(select(UserModel, PatientModel.id, PatientModel.doctor_id)
                      .outerjoin(PatientModel, PatientModel.user_id == UserModel.id)
                      .order_by(UserModel.email))
    return [
        DirectoryUser(id=user.id, email=user.email, role=user.role, is_active=user.is_active,
                      email_verified=user.email_verified, display_name=user.display_name, archived_at=user.archived_at,
                      patient_id=patient_id, doctor_id=doctor_id)
        for user, patient_id, doctor_id in rows
    ]


def _change_status(user_id: UUID, is_active: bool, admin: UserModel, db: Session, *, archive: bool = False) -> None:
    action = "archived" if archive else ("restored" if is_active else "suspended")
    # Serialize SQLite admin changes before inspecting the last administrator.
    append_audit(db, admin.id, f"user.{action}", user_id)
    user = db.get(UserModel, user_id)
    if user is None:
        raise HTTPException(404, "Account not found.")
    if user.role == UserRole.admin and user.is_active and not is_active:
        active_admins = db.scalars(select(UserModel.id).where(
            UserModel.role == UserRole.admin, UserModel.is_active.is_(True), UserModel.email_verified.is_(True),
        ).order_by(UserModel.id).with_for_update()).all()
        if user.email_verified and len(active_admins) <= 1:
            raise HTTPException(409, "Keep at least one active administrator.")
    if user.is_active != is_active:
        user.is_active = is_active
        user.auth_version += 1
    if archive:
        user.archived_at = user.archived_at or datetime.now(UTC)
    elif is_active:
        user.archived_at = None
    db.commit()


@router.patch("/users/{user_id}/status", status_code=204)
def set_status(user_id: UUID, body: UserStatus, admin: Admin, db: DB):
    _change_status(user_id, body.is_active, admin, db)


@router.patch("/users/{user_id}/label", status_code=204)
def set_label(user_id: UUID, body: UserLabel, admin: Admin, db: DB):
    user = db.get(UserModel, user_id)
    if user is None:
        raise HTTPException(404, "Account not found.")
    user.display_name = body.display_name or None
    append_audit(db, admin.id, "user.label.updated", user_id)
    db.commit()


@router.post("/users/{user_id}/archive", status_code=204)
def archive_account(user_id: UUID, admin: Admin, db: DB):
    _change_status(user_id, False, admin, db, archive=True)


@router.put("/patients/{patient_id}/assignment", status_code=204)
def assign_doctor(patient_id: UUID, body: Assignment, admin: Admin, db: DB):
    patient = db.get(PatientModel, patient_id)
    if patient is None:
        raise HTTPException(404, "Patient profile not found.")
    if body.doctor_id is not None:
        doctor = db.get(UserModel, body.doctor_id)
        if not doctor or doctor.role != UserRole.doctor or not doctor.is_active or not doctor.email_verified:
            raise HTTPException(422, "Choose an active, verified doctor.")
    patient.doctor_id = body.doctor_id
    append_audit(db, admin.id, "patient.assignment.updated", patient_id)
    db.commit()


@router.get("/settings")
def get_settings(_admin: Admin, db: DB) -> Settings:
    row = db.get(SystemSettingsModel, 1)
    return Settings(registration_open=row.registration_open, forum_posting=row.forum_posting)


@router.put("/settings")
def update_settings(body: Settings, admin: Admin, db: DB) -> Settings:
    db.execute(update(SystemSettingsModel).where(SystemSettingsModel.id == 1).values(**body.model_dump()))
    append_audit(db, admin.id, "settings.updated", None)
    db.commit()
    return body


@router.get("/analytics")
def analytics(_admin: Admin, db: DB) -> Analytics:
    reconcile_pending(db)
    now = datetime.now(UTC)
    since = now - timedelta(days=30)
    recent = QuestionModel.created_at >= since, QuestionModel.created_at <= now
    count, distinct = db.execute(select(func.count(), func.count(func.distinct(QuestionModel.author_id)))
                                 .where(*recent)).one()
    day = func.date(QuestionModel.created_at) if db.bind.dialect.name == "sqlite" else cast(QuestionModel.created_at, Date)
    breakdown = db.execute(
        select(day, UserModel.role, QuestionModel.category, QuestionModel.status, func.count())
        .join(UserModel, UserModel.id == QuestionModel.author_id).where(*recent)
        .group_by(day, UserModel.role, QuestionModel.category, QuestionModel.status).order_by(day.desc())
    ).all()
    feedback = db.execute(
        select(AnswerFeedbackModel.rating, AnswerFeedbackModel.accuracy_concern,
               func.count()).join(AnswerModel).join(QuestionModel).where(*recent)
        .group_by(AnswerFeedbackModel.rating, AnswerFeedbackModel.accuracy_concern)
    ).all()
    concerns = db.execute(
        select(QuestionModel.category, AnswerModel.sources)
        .select_from(AnswerFeedbackModel)
        .join(AnswerModel, AnswerModel.id == AnswerFeedbackModel.answer_id)
        .join(QuestionModel, QuestionModel.id == AnswerModel.question_id)
        .where(*recent, AnswerFeedbackModel.accuracy_concern.is_(True))
    )
    by_category: Counter[str] = Counter()
    by_source: Counter[str] = Counter()
    for category, sources in concerns:
        by_category[category or "General"] += 1
        by_source.update(set(_source_titles(sources)))
    return Analytics(
        since=since, until=now, active_submitters=distinct, questions=count,
        answered=sum(n for _, _, _, status, n in breakdown if status == "answered"),
        helpful=sum(n for rating, _, n in feedback if rating == "helpful"),
        not_helpful=sum(n for rating, _, n in feedback if rating == "not-helpful"),
        accuracy_concerns=sum(n for _, concern, n in feedback if concern),
        daily=[{"date": str(date), "role": role, "category": category or "General", "status": status, "count": n}
               for date, role, category, status, n in breakdown],
        concerns_by_category=dict(by_category.most_common()),
        concerns_by_source=dict(by_source.most_common(10)),
    )


def _source_titles(sources: list) -> list[str]:
    return [source["title"] for source in sources if isinstance(source, dict) and isinstance(source.get("title"), str)]


@router.get("/reviews")
def list_reviews(_admin: Admin, db: DB, offset: Annotated[int, Query(ge=0)] = 0) -> ReviewPage:
    page_size = 25
    rows = db.execute(
        select(AnswerFeedbackModel, AnswerModel, QuestionModel.category, AnswerTriageModel)
        .select_from(AnswerFeedbackModel)
        .join(AnswerModel, AnswerModel.id == AnswerFeedbackModel.answer_id)
        .join(QuestionModel, QuestionModel.id == AnswerModel.question_id)
        .outerjoin(AnswerTriageModel, AnswerTriageModel.answer_id == AnswerModel.id)
        .order_by(AnswerFeedbackModel.accuracy_concern.desc(), AnswerModel.created_at.desc(), AnswerModel.id)
        .offset(offset).limit(page_size + 1)
    ).all()
    items = []
    for feedback, answer, category, triage in rows[:page_size]:
        current = triage is not None and triage.feedback_version == feedback.version
        items.append(ReviewItem(
            answer_id=answer.id, question_id=answer.question_id, category=category,
            created_at=answer.created_at, status=triage.status if current else None, version=feedback.version,
            updated_at=triage.updated_at if current else None, rating=feedback.rating,
            accuracy_concern=feedback.accuracy_concern, sources=_source_titles(answer.sources),
            passage_ids=list(dict.fromkeys(
                source["chunk_id"] for source in answer.sources
                if isinstance(source, dict) and isinstance(source.get("chunk_id"), str)
            )),
        ))
    return ReviewPage(items=items, has_more=len(rows) > page_size)


@router.put("/reviews/{answer_id}", status_code=204)
def review_answer(answer_id: UUID, body: Review, admin: Admin, db: DB):
    # Compare and rotate the version atomically, including between two reviewers.
    version = uuid4()
    changed = db.execute(update(AnswerFeedbackModel).where(
        AnswerFeedbackModel.answer_id == answer_id, AnswerFeedbackModel.version == body.version,
    ).values(version=version))
    if not changed.rowcount:
        raise HTTPException(409, "Feedback changed. Reload the queue before updating triage.")
    row = db.get(AnswerTriageModel, answer_id)
    if row is None:
        row = AnswerTriageModel(answer_id=answer_id)
        db.add(row)
    row.feedback_version = version
    row.status = body.status
    row.updated_at = datetime.now(UTC)
    append_audit(db, admin.id, f"feedback.triage.{body.status}", answer_id)
    db.commit()
