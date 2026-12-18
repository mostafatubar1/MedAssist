from __future__ import annotations

from typing import Literal
from uuid import UUID

from pydantic import Field, field_validator

from shared.python.schemas import Record, RequestBody, UserRole, UtcTimestamp


class TopicCreate(RequestBody):
    category: Literal["Appointments", "Evidence", "Preventive care", "Treatments"]
    title: str = Field(min_length=1, max_length=100)
    body: str = Field(min_length=1, max_length=900)

    @field_validator("title", "body")
    @classmethod
    def nonblank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("This field cannot be blank.")
        return value.strip()


class TopicUpdate(RequestBody):
    title: str | None = Field(default=None, min_length=1, max_length=100)
    body: str | None = Field(default=None, min_length=1, max_length=900)

    @field_validator("title", "body")
    @classmethod
    def nonblank(cls, value: str | None) -> str | None:
        if value is not None and not value.strip():
            raise ValueError("This field cannot be blank.")
        return value.strip() if value is not None else None


class ReplyCreate(RequestBody):
    body: str = Field(min_length=1, max_length=600)

    @field_validator("body")
    @classmethod
    def nonblank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("This field cannot be blank.")
        return value.strip()


class ReplyUpdate(RequestBody):
    body: str = Field(min_length=1, max_length=600)

    @field_validator("body")
    @classmethod
    def nonblank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("This field cannot be blank.")
        return value.strip()


class ReportCreate(RequestBody):
    reason: Literal["Private information", "Unsafe advice", "Harassment", "Other"]
    details: str | None = Field(default=None, max_length=500)

    @field_validator("details")
    @classmethod
    def clean_details(cls, value: str | None) -> str | None:
        return value.strip() or None if value else None


class ModerationUpdate(RequestBody):
    hidden: bool


class ReportUpdate(RequestBody):
    status: Literal["open", "resolved"]


class ForumReply(Record):
    id: UUID
    topic_id: UUID
    author_role: UserRole
    is_owner: bool
    body: str
    created_at: UtcTimestamp
    updated_at: UtcTimestamp
    hidden: bool = False


class ForumTopicSummary(Record):
    id: UUID
    author_role: UserRole
    is_owner: bool
    category: str
    title: str
    body: str
    reply_count: int
    created_at: UtcTimestamp
    updated_at: UtcTimestamp
    hidden: bool = False


class ForumTopicList(Record):
    items: list[ForumTopicSummary]
    posting_enabled: bool


class ForumTopic(ForumTopicSummary):
    replies: list[ForumReply]


class ForumReport(Record):
    id: UUID
    topic_id: UUID
    topic_title: str
    reporter_role: UserRole
    reason: str
    details: str | None
    status: Literal["open", "resolved"]
    created_at: UtcTimestamp
    resolved_at: UtcTimestamp | None


class ForumReportList(Record):
    items: list[ForumReport]
    total: int
