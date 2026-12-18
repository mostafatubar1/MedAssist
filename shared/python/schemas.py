from __future__ import annotations

from datetime import UTC, date, datetime
from enum import StrEnum
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StrictBool,
    StringConstraints,
    field_validator,
    model_validator,
)


def utc_timestamp(value: datetime) -> datetime:
    # SQLite returns naive values even when the table column is timezone-aware.
    return value.astimezone(UTC) if value.tzinfo else value.replace(tzinfo=UTC)


UtcTimestamp = Annotated[datetime, AfterValidator(utc_timestamp)]
RequiredLabel = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
MapDuration = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Severity = Annotated[int, Field(strict=True, ge=1, le=10)]


class UserRole(StrEnum):
    patient = "patient"
    doctor = "doctor"
    admin = "admin"


class QuestionStatus(StrEnum):
    pending = "pending"
    answered = "answered"
    abstained = "abstained"
    failed = "failed"


class QuestionCategory(StrEnum):
    symptoms = "Symptoms"
    treatments = "Treatments"
    interactions = "Drug interactions"
    prevention = "Preventive care"


class FeedbackRating(StrEnum):
    helpful = "helpful"
    not_helpful = "not-helpful"
    accuracy_concern = "accuracy-concern"


class ConsentCategory(StrEnum):
    conversation = "Conversation history"
    body_map = "Body map reports"
    profile = "Profile information"
    consultation = "Consultation notes"


class PainType(StrEnum):
    aching = "Aching"
    burning = "Burning"
    cramping = "Cramping"
    pressure = "Pressure"
    sharp = "Sharp"
    tingling = "Tingling"
    other = "Other"


class MessageRole(StrEnum):
    patient = "patient"
    doctor = "doctor"
    assistant = "assistant"
    system = "system"


class RequestBody(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Record(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class MenuItem(Record):
    id: str
    parent_id: str | None = None
    role: UserRole
    path: str
    label: str
    icon: str
    position: int


class User(Record):
    id: UUID
    email: str
    role: UserRole
    created_at: UtcTimestamp
    patient_id: UUID | None = None
    menu: list[MenuItem] = Field(default_factory=list)


class SignupRequest(RequestBody):
    email: EmailStr
    password: str = Field(min_length=8, max_length=1024)
    role: UserRole = UserRole.patient

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, value: object) -> object:
        return value.strip().lower() if isinstance(value, str) else value


class LoginRequest(RequestBody):
    # Existing accounts may use addresses accepted before signup validation.
    email: str
    password: str


class AuthToken(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    user: User


class BodyMapArea(RequestBody):
    id: RequiredLabel
    region: RequiredLabel
    pain_type: PainType
    severity: Severity
    duration: MapDuration


class BodyMapContext(RequestBody):
    created_at: AwareDatetime
    areas: list[BodyMapArea] = Field(min_length=1, max_length=256)

    @field_validator("areas")
    @classmethod
    def unique_area_ids(cls, areas: list[BodyMapArea]) -> list[BodyMapArea]:
        if len({area.id for area in areas}) != len(areas):
            raise ValueError("Each body-map area must have a distinct ID")
        return areas


MAX_QUESTION_MAP_AREAS = 24


class QuestionCreate(RequestBody):
    request_id: UUID
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1200)]
    category: QuestionCategory
    body_map: BodyMapContext | None = None
    external_ok: StrictBool

    @field_validator("body_map")
    @classmethod
    def bounded_map(cls, body_map: BodyMapContext | None) -> BodyMapContext | None:
        if body_map and len(body_map.areas) > MAX_QUESTION_MAP_AREAS:
            raise ValueError(f"Questions can include up to {MAX_QUESTION_MAP_AREAS} body-map areas.")
        return body_map


class Question(Record):
    id: UUID
    patient_id: UUID | None
    doctor_id: UUID | None = None
    text: str
    category: QuestionCategory | None = None
    status: QuestionStatus
    created_at: UtcTimestamp


class Citation(BaseModel):
    # Legacy rows can contain sources saved before chunk IDs were added.
    chunk_id: str | None = None
    title: str
    url: str
    snippet: str | None = None


class Answer(Record):
    id: UUID
    question_id: UUID
    text: str
    sources: list[Citation] = Field(default_factory=list)
    grounding_confidence: float | None = Field(default=None, ge=0, le=1)
    created_at: UtcTimestamp
    rating: FeedbackRating | None = None
    accuracy_concern: bool = False


class QuestionResult(BaseModel):
    question: Question
    answer: Answer | None = None
    reason: str | None = None


class FeedbackWrite(RequestBody):
    rating: FeedbackRating
    accuracy_concern: bool = False


class Feedback(Record):
    answer_id: UUID
    rating: FeedbackRating
    accuracy_concern: bool = False


class PainReportCreate(RequestBody):
    patient_id: UUID
    body_region: RequiredLabel
    pain_type: RequiredLabel
    severity: Severity
    duration: RequiredLabel


class PainReport(PainReportCreate):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    created_at: UtcTimestamp


class ConsentSettingUpdate(RequestBody):
    patient_id: UUID
    data_category: ConsentCategory
    shared: StrictBool


class ConsentSetting(Record):
    id: UUID
    patient_id: UUID
    data_category: ConsentCategory
    shared: bool


class AuditLogEntry(Record):
    id: UUID
    actor_id: UUID
    action: str
    target_id: UUID | None = None
    timestamp: UtcTimestamp
    prev_hash: str | None = None
    hash: str


class AdminQueueItem(Record):
    id: UUID
    status: QuestionStatus
    created_at: UtcTimestamp


class DoctorQueueItem(AdminQueueItem):
    patient_id: UUID
    patient_name: str | None = None
    text: str


class ConversationMessage(BaseModel):
    role: MessageRole
    content: str
    timestamp: UtcTimestamp
    has_reference: bool = False
    answer_id: UUID | None = None
    question_id: UUID | None = None
    status: QuestionStatus | None = None
    reason: str | None = None
    sources: list[Citation] = Field(default_factory=list)


class PatientThreadSummary(BaseModel):
    patient_id: UUID
    patient_name: str | None = None


class PatientThread(BaseModel):
    patient_id: UUID
    doctor_id: UUID
    updated_at: UtcTimestamp | None = None
    messages: list[ConversationMessage] = Field(default_factory=list)


class EvaluationRun(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: date
    index_digest: str = Field(pattern=r"^[0-9a-f]{64}$")
    n: int = Field(gt=0)
    sample_id: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$")
    accuracy_reviewed: int | None = Field(default=None, gt=0)
    accuracy_correct: int | None = Field(default=None, ge=0)
    accuracy: float | None = Field(default=None, ge=0, le=1)
    faithfulness: float | None = Field(default=None, ge=0, le=1)
    retrieval_quality: float | None = Field(default=None, ge=0, le=1)
    latency_ms: float | None = Field(default=None, ge=0, allow_inf_nan=False)

    @model_validator(mode="after")
    def accuracy_sample(self) -> EvaluationRun:
        reviewed, correct = self.accuracy_reviewed, self.accuracy_correct
        if self.accuracy is None:
            if reviewed is not None or correct is not None:
                raise ValueError("Accuracy counts require an accuracy result.")
        elif (reviewed is None or correct is None or not correct <= reviewed <= self.n
              or abs(self.accuracy - correct / reviewed) > 0.00001):
            raise ValueError("Accuracy must match the reviewed sample counts.")
        return self


class EvaluationStatus(BaseModel):
    run: EvaluationRun | None = None
