from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.auth.dependencies import get_current_user, require_roles
from backend.database import get_db
from backend.forum.models import ForumReplyModel, ForumReportModel, ForumTopicModel
from backend.forum.schemas import (
    ForumReply,
    ForumReport,
    ForumReportList,
    ForumTopic,
    ForumTopicList,
    ForumTopicSummary,
    ModerationUpdate,
    ReplyCreate,
    ReplyUpdate,
    ReportCreate,
    ReportUpdate,
    TopicCreate,
    TopicUpdate,
)
from backend.models import UserModel
from backend.security.access import append_audit
from shared.python.schemas import UserRole

router = APIRouter(prefix="/api/forum", tags=["forum"])
MEMBER_ROLES = (UserRole.patient, UserRole.doctor)


def _posting_enabled(db: Session) -> bool:
    # Settings remain owned by operations; import lazily so the domain stays
    # importable while the operations router is being assembled.
    from backend.operations import forum_posting_enabled

    return forum_posting_enabled(db)


def _require_posting(db: Session) -> None:
    if not _posting_enabled(db):
        raise HTTPException(status_code=403, detail="Community posting is currently disabled.")


def _topic(db: Session, topic_id: UUID, admin: bool = False) -> ForumTopicModel:
    query = select(ForumTopicModel).where(ForumTopicModel.id == topic_id)
    if not admin:
        query = query.where(ForumTopicModel.hidden.is_(False))
    topic = db.scalar(query)
    if topic is None:
        raise HTTPException(status_code=404, detail="Discussion not found.")
    return topic


def _reply(db: Session, reply_id: UUID, admin: bool = False) -> ForumReplyModel:
    query = select(ForumReplyModel).join(ForumTopicModel).where(ForumReplyModel.id == reply_id)
    if not admin:
        query = query.where(ForumTopicModel.hidden.is_(False), ForumReplyModel.hidden.is_(False))
    reply = db.scalar(query)
    if reply is None:
        raise HTTPException(status_code=404, detail="Reply not found.")
    return reply


def _topic_summary(db: Session, topic: ForumTopicModel, user: UserModel, admin: bool) -> ForumTopicSummary:
    author = db.get(UserModel, topic.author_id)
    count_query = select(func.count(ForumReplyModel.id)).where(ForumReplyModel.topic_id == topic.id)
    if not admin:
        count_query = count_query.where(ForumReplyModel.hidden.is_(False))
    count = db.scalar(count_query) or 0
    return ForumTopicSummary(
        id=topic.id, author_role=author.role, is_owner=topic.author_id == user.id,
        category=topic.category, title=topic.title, body=topic.body,
        reply_count=count, created_at=topic.created_at, updated_at=topic.updated_at,
        hidden=topic.hidden if admin else False,
    )


def _reply_schema(db: Session, reply: ForumReplyModel, user: UserModel, admin: bool) -> ForumReply:
    author = db.get(UserModel, reply.author_id)
    return ForumReply(
        id=reply.id, topic_id=reply.topic_id, author_role=author.role,
        is_owner=reply.author_id == user.id, body=reply.body,
        created_at=reply.created_at, updated_at=reply.updated_at,
        hidden=reply.hidden if admin else False,
    )


@router.get("/topics", response_model=ForumTopicList)
def list_topics(
    user: Annotated[UserModel, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    q: str = Query(default="", max_length=120),
    category: str | None = Query(default=None, max_length=40),
) -> ForumTopicList:
    admin = user.role == UserRole.admin
    query = select(ForumTopicModel)
    if not admin:
        if user.role not in {role.value for role in MEMBER_ROLES}:
            raise HTTPException(status_code=403, detail="This account cannot access the community.")
        query = query.where(ForumTopicModel.hidden.is_(False))
    if category:
        query = query.where(ForumTopicModel.category == category)
    needle = q.strip()
    if needle:
        query = query.where(ForumTopicModel.title.ilike(f"%{needle}%") | ForumTopicModel.body.ilike(f"%{needle}%"))
    topics = db.scalars(query.order_by(ForumTopicModel.created_at.desc(), ForumTopicModel.id.desc())).all()
    return ForumTopicList(items=[_topic_summary(db, topic, user, admin) for topic in topics],
                          posting_enabled=_posting_enabled(db))


@router.get("/topics/{topic_id}", response_model=ForumTopic)
def get_topic(
    topic_id: UUID,
    user: Annotated[UserModel, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> ForumTopic:
    admin = user.role == UserRole.admin
    if not admin and user.role not in {role.value for role in MEMBER_ROLES}:
        raise HTTPException(status_code=403, detail="This account cannot access the community.")
    topic = _topic(db, topic_id, admin)
    reply_query = select(ForumReplyModel).where(ForumReplyModel.topic_id == topic.id)
    if not admin:
        reply_query = reply_query.where(ForumReplyModel.hidden.is_(False))
    replies = db.scalars(reply_query.order_by(ForumReplyModel.created_at, ForumReplyModel.id)).all()
    summary = _topic_summary(db, topic, user, admin)
    return ForumTopic(**summary.model_dump(), replies=[_reply_schema(db, reply, user, admin) for reply in replies])


@router.post("/topics", response_model=ForumTopic, status_code=201)
def create_topic(
    payload: TopicCreate,
    user: Annotated[UserModel, Depends(require_roles(*MEMBER_ROLES))],
    db: Annotated[Session, Depends(get_db)],
) -> ForumTopic:
    _require_posting(db)
    topic = ForumTopicModel(author_id=user.id, category=payload.category, title=payload.title, body=payload.body)
    db.add(topic)
    db.flush()
    append_audit(db, user.id, "forum.topic.create", topic.id)
    db.commit()
    db.refresh(topic)
    return get_topic(topic.id, user, db)


@router.patch("/topics/{topic_id}", response_model=ForumTopic)
def update_topic(
    topic_id: UUID,
    payload: TopicUpdate,
    user: Annotated[UserModel, Depends(require_roles(*MEMBER_ROLES))],
    db: Annotated[Session, Depends(get_db)],
) -> ForumTopic:
    _require_posting(db)
    topic = _topic(db, topic_id)
    if topic.author_id != user.id:
        raise HTTPException(status_code=404, detail="Discussion not found.")
    for key, value in payload.model_dump(exclude_unset=True).items():
        if value is not None:
            setattr(topic, key, value)
    append_audit(db, user.id, "forum.topic.update", topic.id)
    db.commit()
    db.refresh(topic)
    return get_topic(topic.id, user, db)


@router.delete("/topics/{topic_id}", status_code=204)
def delete_topic(
    topic_id: UUID,
    user: Annotated[UserModel, Depends(require_roles(*MEMBER_ROLES))],
    db: Annotated[Session, Depends(get_db)],
) -> Response:
    _require_posting(db)
    topic = _topic(db, topic_id)
    if topic.author_id != user.id:
        raise HTTPException(status_code=404, detail="Discussion not found.")
    append_audit(db, user.id, "forum.topic.delete", topic.id)
    db.delete(topic)
    db.commit()
    return Response(status_code=204)


@router.post("/topics/{topic_id}/replies", response_model=ForumReply, status_code=201)
def create_reply(
    topic_id: UUID,
    payload: ReplyCreate,
    user: Annotated[UserModel, Depends(require_roles(*MEMBER_ROLES))],
    db: Annotated[Session, Depends(get_db)],
) -> ForumReply:
    _require_posting(db)
    topic = _topic(db, topic_id)
    reply = ForumReplyModel(topic_id=topic.id, author_id=user.id, body=payload.body)
    db.add(reply)
    db.flush()
    append_audit(db, user.id, "forum.reply.create", reply.id)
    db.commit()
    db.refresh(reply)
    return _reply_schema(db, reply, user, False)


@router.patch("/replies/{reply_id}", response_model=ForumReply)
def update_reply(
    reply_id: UUID,
    payload: ReplyUpdate,
    user: Annotated[UserModel, Depends(require_roles(*MEMBER_ROLES))],
    db: Annotated[Session, Depends(get_db)],
) -> ForumReply:
    _require_posting(db)
    reply = _reply(db, reply_id)
    if reply.author_id != user.id:
        raise HTTPException(status_code=404, detail="Reply not found.")
    reply.body = payload.body
    reply.updated_at = datetime.now(UTC)
    append_audit(db, user.id, "forum.reply.update", reply.id)
    db.commit()
    db.refresh(reply)
    return _reply_schema(db, reply, user, False)


@router.delete("/replies/{reply_id}", status_code=204)
def delete_reply(
    reply_id: UUID,
    user: Annotated[UserModel, Depends(require_roles(*MEMBER_ROLES))],
    db: Annotated[Session, Depends(get_db)],
) -> Response:
    _require_posting(db)
    reply = _reply(db, reply_id)
    if reply.author_id != user.id:
        raise HTTPException(status_code=404, detail="Reply not found.")
    append_audit(db, user.id, "forum.reply.delete", reply.id)
    db.delete(reply)
    db.commit()
    return Response(status_code=204)


@router.post("/topics/{topic_id}/reports", response_model=ForumReport, status_code=201)
def report_topic(
    topic_id: UUID,
    payload: ReportCreate,
    user: Annotated[UserModel, Depends(require_roles(*MEMBER_ROLES))],
    db: Annotated[Session, Depends(get_db)],
) -> ForumReport:
    _require_posting(db)
    topic = _topic(db, topic_id)
    report = ForumReportModel(topic_id=topic.id, reporter_id=user.id, reason=payload.reason, details=payload.details)
    db.add(report)
    db.flush()
    append_audit(db, user.id, "forum.report.create", report.id)
    db.commit()
    db.refresh(report)
    return ForumReport(
        id=report.id, topic_id=report.topic_id, topic_title=topic.title, reporter_role=user.role,
        reason=report.reason, details=report.details, status=report.status,
        created_at=report.created_at, resolved_at=report.resolved_at,
    )


@router.get("/reports", response_model=ForumReportList)
def list_reports(
    user: Annotated[UserModel, Depends(require_roles(UserRole.admin))],
    db: Annotated[Session, Depends(get_db)],
    report_status: str | None = Query(default=None, alias="status", pattern="^(open|resolved)$"),
) -> ForumReportList:
    query = select(ForumReportModel, ForumTopicModel.title, UserModel.role).select_from(ForumReportModel).join(
        ForumTopicModel, ForumTopicModel.id == ForumReportModel.topic_id,
    ).join(
        UserModel, UserModel.id == ForumReportModel.reporter_id,
    )
    if report_status:
        query = query.where(ForumReportModel.status == report_status)
    reports = db.execute(query.order_by(ForumReportModel.created_at.desc(), ForumReportModel.id.desc())).all()
    items = []
    for report, topic_title, reporter_role in reports:
        items.append(ForumReport(
            id=report.id, topic_id=report.topic_id, topic_title=topic_title, reporter_role=reporter_role,
            reason=report.reason, details=report.details, status=report.status,
            created_at=report.created_at, resolved_at=report.resolved_at,
        ))
    return ForumReportList(items=items, total=len(items))


@router.patch("/reports/{report_id}", response_model=ForumReport)
def update_report(
    report_id: UUID,
    payload: ReportUpdate,
    user: Annotated[UserModel, Depends(require_roles(UserRole.admin))],
    db: Annotated[Session, Depends(get_db)],
) -> ForumReport:
    report = db.get(ForumReportModel, report_id)
    if report is None:
        raise HTTPException(status_code=404, detail="Report not found.")
    report.status = payload.status
    report.resolved_by = user.id if payload.status == "resolved" else None
    report.resolved_at = datetime.now(UTC) if payload.status == "resolved" else None
    append_audit(db, user.id, f"forum.report.{payload.status}", report.id)
    db.commit()
    db.refresh(report)
    reporter = db.get(UserModel, report.reporter_id)
    return ForumReport(
        id=report.id, topic_id=report.topic_id, topic_title=db.get(ForumTopicModel, report.topic_id).title,
        reporter_role=reporter.role,
        reason=report.reason, details=report.details, status=report.status,
        created_at=report.created_at, resolved_at=report.resolved_at,
    )


def _moderate_topic(topic_id: UUID, payload: ModerationUpdate, user: UserModel, db: Session) -> ForumTopic:
    topic = _topic(db, topic_id, admin=True)
    topic.hidden = payload.hidden
    topic.hidden_by = user.id if payload.hidden else None
    topic.hidden_at = datetime.now(UTC) if payload.hidden else None
    append_audit(db, user.id, "forum.topic.hide" if payload.hidden else "forum.topic.restore", topic.id)
    db.commit()
    db.refresh(topic)
    return get_topic(topic.id, user, db)


@router.patch("/topics/{topic_id}/moderation", response_model=ForumTopic)
def moderate_topic(
    topic_id: UUID,
    payload: ModerationUpdate,
    user: Annotated[UserModel, Depends(require_roles(UserRole.admin))],
    db: Annotated[Session, Depends(get_db)],
) -> ForumTopic:
    return _moderate_topic(topic_id, payload, user, db)


@router.patch("/replies/{reply_id}/moderation", response_model=ForumReply)
def moderate_reply(
    reply_id: UUID,
    payload: ModerationUpdate,
    user: Annotated[UserModel, Depends(require_roles(UserRole.admin))],
    db: Annotated[Session, Depends(get_db)],
) -> ForumReply:
    reply = _reply(db, reply_id, admin=True)
    reply.hidden = payload.hidden
    reply.hidden_by = user.id if payload.hidden else None
    reply.hidden_at = datetime.now(UTC) if payload.hidden else None
    append_audit(db, user.id, "forum.reply.hide" if payload.hidden else "forum.reply.restore", reply.id)
    db.commit()
    db.refresh(reply)
    return _reply_schema(db, reply, user, True)
