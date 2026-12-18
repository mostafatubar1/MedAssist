from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.auth.dependencies import require_roles
from backend.config import RAG_INDEX_PATH, RAG_MIN_SCORE, RAG_MODEL_CACHE
from backend.database import get_db
from backend.models import AnswerFeedbackModel, AnswerModel, ConsentSettingModel, QuestionModel, UserModel
from backend.rag_core.answer import (
    AnswerRateLimited,
    AnswerUnavailable,
    generate_answer,
    refusal_reason,
    validate_answer_sources,
)
from backend.rag_core.index import IndexUnavailableError, KnowledgeIndex, QueryTooLongError
from backend.security.access import append_audit, get_patient
from shared.python.schemas import (
    Answer,
    ConsentCategory,
    Feedback,
    FeedbackWrite,
    Question,
    QuestionCreate,
    QuestionResult,
    UserRole,
)

router = APIRouter(prefix="/api/rag", tags=["questions"])
QuestionAuthor = Annotated[UserModel, Depends(require_roles(UserRole.patient, UserRole.doctor))]


@lru_cache(maxsize=1)
def _load_index() -> KnowledgeIndex:
    return KnowledgeIndex.load(index_path=RAG_INDEX_PATH, model_cache=RAG_MODEL_CACHE, min_score=RAG_MIN_SCORE)


def get_index_loader() -> Callable[[], KnowledgeIndex]:
    # Resolve the loader without opening the index before the question is authorized and stored.
    return _load_index


def get_generator():
    """Overrideable adapter for one question, its evidence and a category focus."""
    return generate_answer


Generator = Annotated[Callable, Depends(get_generator)]


QUESTION_WINDOW = timedelta(minutes=5)
INTERRUPTED_REASON = "This submission was interrupted or exceeded its processing window. Submit again if you want a new request."


def reconcile_pending(db: Session) -> None:
    cutoff = datetime.now(UTC) - QUESTION_WINDOW
    expired = (QuestionModel.status == "pending", QuestionModel.created_at <= cutoff)
    if db.scalar(select(QuestionModel.id).where(*expired).limit(1)) is not None:
        db.execute(update(QuestionModel).where(*expired).values(status="failed", reason=INTERRUPTED_REASON))
        db.commit()


def _finish(db: Session, question_id: UUID, outcome: str, reason: str | None = None,
            answer: AnswerModel | None = None) -> QuestionResult:
    changed = db.execute(update(QuestionModel).where(
        QuestionModel.id == question_id, QuestionModel.status == "pending",
        QuestionModel.created_at > datetime.now(UTC) - QUESTION_WINDOW,
    ).values(status=outcome, reason=reason))
    if not changed.rowcount:
        db.execute(update(QuestionModel).where(
            QuestionModel.id == question_id, QuestionModel.status == "pending",
        ).values(status="failed", reason=INTERRUPTED_REASON))
        db.commit()
        raise HTTPException(status_code=504, detail=INTERRUPTED_REASON)
    if answer is not None:
        db.add(answer)
    db.commit()
    return _result(db, db.get(QuestionModel, question_id))


def _result(db: Session, question: QuestionModel) -> QuestionResult:
    answer = db.scalar(select(AnswerModel).where(AnswerModel.question_id == question.id))
    if answer is None:
        return QuestionResult(question=Question.model_validate(question), reason=question.reason)
    feedback = db.get(AnswerFeedbackModel, answer.id)
    data = {"id": answer.id, "question_id": answer.question_id, "text": answer.text,
            "sources": answer.sources or [], "grounding_confidence": answer.grounding_confidence,
            "created_at": answer.created_at, "rating": feedback.rating if feedback else None,
            "accuracy_concern": bool(feedback and feedback.accuracy_concern)}
    return QuestionResult(question=Question.model_validate(question), answer=Answer.model_validate(data), reason=question.reason)


@router.post("/questions", response_model=QuestionResult, status_code=status.HTTP_201_CREATED)
def ask_question(
    body: QuestionCreate,
    db: Annotated[Session, Depends(get_db)],
    user: QuestionAuthor,
    load_index: Annotated[Callable[[], KnowledgeIndex], Depends(get_index_loader)],
    generator: Generator,
):
    patient = get_patient(db, user) if user.role == UserRole.patient else None
    if patient is None and body.body_map is not None:
        raise HTTPException(status_code=422, detail="Body maps are available for patient questions.")
    reason = refusal_reason(body.text)
    if reason:
        raise HTTPException(status_code=422, detail=reason)
    if not body.external_ok:
        raise HTTPException(status_code=422, detail="Confirm permission for this general question and bounded evidence before submitting.")
    doctor_id = None
    if patient is not None:
        conversation_shared = db.scalar(select(ConsentSettingModel.id).where(
            ConsentSettingModel.patient_id == patient.id,
            ConsentSettingModel.data_category == ConsentCategory.conversation.value,
            ConsentSettingModel.shared.is_(True),
        ))
        if conversation_shared:
            doctor_id = patient.doctor_id
    question = QuestionModel(
        author_id=user.id, patient_id=patient.id if patient else None, doctor_id=doctor_id,
        request_id=body.request_id, text=body.text, category=body.category.value, status="pending",
    )
    db.add(question)
    try:
        db.flush()
        question_id, created_at = question.id, question.created_at
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        # Do not replay an intentional request after a duplicate or uncertain insert.
        raise HTTPException(status_code=409, detail="This request ID has already been used. Reload your history.") from exc

    labels = tuple(area.region for area in body.body_map.areas) if body.body_map else ()
    try:
        hits = load_index().search(body.text, region_labels=labels)
        if not hits:
            return _finish(db, question_id, "abstained", "The local knowledge base did not contain enough relevant evidence.")
        if created_at <= datetime.now(UTC) - QUESTION_WINDOW:
            return _finish(db, question_id, "failed", INTERRUPTED_REASON)
        answer_text, sources = generator(body.text, hits, category=body.category.value)
        if not answer_text or not sources:
            return _finish(db, question_id, "abstained", "The available evidence could not support a validated answer.")
        if not validate_answer_sources(answer_text, sources, hits):
            return _finish(db, question_id, "abstained", "The answer could not be matched to the retrieved evidence.")
        answer = AnswerModel(question_id=question_id, text=answer_text, sources=sources, grounding_confidence=None)
        return _finish(db, question_id, "answered", answer=answer)
    except HTTPException:
        raise
    except QueryTooLongError as exc:
        reason = ("The question and attached areas exceed the local evidence encoder limit. Shorten the question or exclude the map."
                  if labels else "The question is too long for the local evidence encoder. Shorten it and try again.")
        _finish(db, question_id, "failed", reason)
        raise HTTPException(status_code=422, detail=reason) from exc
    except AnswerRateLimited as exc:
        reason = "The answer service is rate limited. Try again later."
        _finish(db, question_id, "failed", reason)
        headers = {"Retry-After": exc.retry_after} if exc.retry_after else None
        raise HTTPException(status_code=429, detail=reason, headers=headers) from exc
    except IndexUnavailableError as exc:
        reason = "The local knowledge base is unavailable."
        _finish(db, question_id, "failed", reason)
        raise HTTPException(status_code=503, detail=reason) from exc
    except AnswerUnavailable as exc:
        reason = str(exc)[:255]
        _finish(db, question_id, "failed", reason)
        raise HTTPException(status_code=503 if "not configured" in reason else 502, detail=reason) from exc
    except Exception as exc:
        db.rollback()
        reason = "The answer service could not complete this request."
        _finish(db, question_id, "failed", reason)
        raise HTTPException(status_code=502, detail=reason) from exc


@router.get("/questions", response_model=list[QuestionResult])
def get_questions(db: Annotated[Session, Depends(get_db)], user: QuestionAuthor):
    reconcile_pending(db)
    questions = db.scalars(select(QuestionModel).where(QuestionModel.author_id == user.id)
                           .order_by(QuestionModel.created_at.desc(), QuestionModel.id.desc())).all()
    return [_result(db, question) for question in questions]


def _owned_answer(db: Session, user: UserModel, answer_id: UUID) -> AnswerModel:
    answer = db.scalar(select(AnswerModel).join(QuestionModel).where(
        AnswerModel.id == answer_id, QuestionModel.author_id == user.id))
    if answer is None:
        raise HTTPException(status_code=404, detail="Answer not found")
    return answer


@router.post("/answers/{answer_id}/feedback", response_model=Feedback, status_code=201)
def create_feedback(answer_id: UUID, body: FeedbackWrite, db: Annotated[Session, Depends(get_db)], user: QuestionAuthor):
    answer = _owned_answer(db, user, answer_id)
    if db.get(AnswerFeedbackModel, answer.id):
        raise HTTPException(status_code=409, detail="Feedback already exists")
    row = AnswerFeedbackModel(
        answer_id=answer.id, rating=body.rating.value,
        accuracy_concern=body.accuracy_concern or body.rating.value == "accuracy-concern",
    )
    db.add(row)
    append_audit(db, user.id, "created_answer_feedback", answer.id)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Feedback already exists") from exc
    return Feedback.model_validate(row)


@router.get("/answers/{answer_id}/feedback", response_model=Feedback)
def get_feedback(answer_id: UUID, db: Annotated[Session, Depends(get_db)], user: QuestionAuthor):
    answer = _owned_answer(db, user, answer_id)
    row = db.get(AnswerFeedbackModel, answer.id)
    if row is None:
        raise HTTPException(status_code=404, detail="Feedback not found")
    return Feedback.model_validate(row)


@router.put("/answers/{answer_id}/feedback", response_model=Feedback)
def update_feedback(answer_id: UUID, body: FeedbackWrite, db: Annotated[Session, Depends(get_db)], user: QuestionAuthor):
    answer = _owned_answer(db, user, answer_id)
    row = db.get(AnswerFeedbackModel, answer.id)
    if row is None:
        raise HTTPException(status_code=404, detail="Feedback not found")
    concern = body.accuracy_concern or body.rating.value == "accuracy-concern"
    if row.rating != body.rating.value or row.accuracy_concern != concern:
        row.version = uuid4()
    row.rating = body.rating.value
    row.accuracy_concern = concern
    append_audit(db, user.id, "updated_answer_feedback", answer.id)
    db.commit()
    return Feedback.model_validate(row)


@router.delete("/answers/{answer_id}/feedback", status_code=204)
def delete_feedback(answer_id: UUID, db: Annotated[Session, Depends(get_db)], user: QuestionAuthor):
    answer = _owned_answer(db, user, answer_id)
    row = db.get(AnswerFeedbackModel, answer.id)
    if row is None:
        raise HTTPException(status_code=404, detail="Feedback not found")
    db.delete(row)
    append_audit(db, user.id, "deleted_answer_feedback", answer.id)
    db.commit()
    return Response(status_code=204)
