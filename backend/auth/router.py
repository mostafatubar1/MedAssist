from __future__ import annotations

import hashlib
import secrets
import smtplib
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import JSONResponse
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.auth.dependencies import get_current_user, require_roles
from backend.auth.mail import send_auth_message
from backend.auth.schemas import (
    AuthAcceptedResponse,
    InvitationRequest,
    InvitationResponse,
    LoginRequest,
    PasswordResetConfirmRequest,
    PasswordResetRequest,
    ResendVerificationRequest,
    SignupRequest,
    SignupResponse,
    TokenRequest,
)
from backend.auth.security import create_access_token, hash_password, verify_and_rehash
from backend.database import get_db
from backend.models import (
    AuthTokenModel,
    ConsentSettingModel,
    MenuItemModel,
    PatientModel,
    UserCredentialModel,
    UserModel,
)
from backend.operations import registration_enabled
from shared.python.schemas import AuthToken, ConsentCategory, MenuItem, User, UserRole

router = APIRouter(prefix="/api/auth", tags=["auth"])
PUBLIC_ACCEPTED = AuthAcceptedResponse(message="If the account is eligible, an email will be sent shortly.")
TOKEN_LIFETIMES = {"verify_email": timedelta(hours=24), "invite": timedelta(hours=24), "reset_password": timedelta(hours=1)}


def _now() -> datetime:
    return datetime.now(UTC)


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _identity(db: Session, user: UserModel) -> User:
    patient_id = None
    if user.role == UserRole.patient:
        patient_id = db.scalar(select(PatientModel.id).where(PatientModel.user_id == user.id))
    menu_rows = db.scalars(
        select(MenuItemModel).where(MenuItemModel.role == user.role).order_by(
            MenuItemModel.position, MenuItemModel.id
        )
    ).all()
    return User(
        id=user.id,
        email=user.email,
        role=user.role,
        created_at=user.created_at,
        patient_id=patient_id,
        menu=[MenuItem.model_validate(item) for item in menu_rows],
    )


def _auth_result(db: Session, user: UserModel) -> AuthToken:
    return AuthToken(
        access_token=create_access_token(user.id, user.role, auth_version=user.auth_version),
        user=_identity(db, user),
    )


def _new_challenge(
    db: Session,
    *,
    purpose: str,
    recipient_email: str,
    user_id=None,
    role: str | None = None,
) -> str:
    token = secrets.token_urlsafe(36)
    db.execute(
        update(AuthTokenModel)
        .where(
            AuthTokenModel.purpose == purpose,
            AuthTokenModel.recipient_email == recipient_email,
            AuthTokenModel.consumed_at.is_(None),
        )
        .values(consumed_at=_now())
    )
    db.add(
        AuthTokenModel(
            user_id=user_id,
            purpose=purpose,
            recipient_email=recipient_email,
            role=role,
            token_hash=_token_hash(token),
            expires_at=_now() + TOKEN_LIFETIMES[purpose],
        )
    )
    return token


def _claim_challenge(db: Session, token: str, purpose: str) -> AuthTokenModel:
    challenge = db.scalar(
        select(AuthTokenModel).where(
            AuthTokenModel.token_hash == _token_hash(token),
            AuthTokenModel.purpose == purpose,
            AuthTokenModel.consumed_at.is_(None),
        )
    )
    if challenge is None:
        raise HTTPException(status_code=400, detail="This link is invalid or has expired.")
    expires_at = challenge.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)
    if expires_at <= _now():
        raise HTTPException(status_code=400, detail="This link is invalid or has expired.")
    claimed_at = _now()
    result = db.execute(
        update(AuthTokenModel)
        .where(
            AuthTokenModel.id == challenge.id,
            AuthTokenModel.consumed_at.is_(None),
            AuthTokenModel.expires_at > claimed_at,
        )
        .values(consumed_at=claimed_at)
        .execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:
        db.rollback()
        raise HTTPException(status_code=400, detail="This link is invalid or has expired.")
    return challenge


def _within_resend_cooldown(db: Session, purpose: str, email: str) -> bool:
    previous = db.scalar(
        select(AuthTokenModel.created_at)
        .where(
            AuthTokenModel.purpose == purpose,
            AuthTokenModel.recipient_email == email,
            AuthTokenModel.consumed_at.is_(None),
        )
        .order_by(AuthTokenModel.created_at.desc())
        .limit(1)
    )
    if previous is None:
        return False
    if previous.tzinfo is None:
        previous = previous.replace(tzinfo=UTC)
    return _now() - previous < timedelta(seconds=60)


def _deliver_challenge(db: Session, email: str, purpose: str, token: str, *, report_failure: bool) -> None:
    try:
        send_auth_message(email, purpose, token)
    except (OSError, RuntimeError, ValueError, smtplib.SMTPException) as exc:
        db.execute(
            update(AuthTokenModel)
            .where(AuthTokenModel.token_hash == _token_hash(token), AuthTokenModel.consumed_at.is_(None))
            .values(consumed_at=_now())
            .execution_options(synchronize_session=False)
        )
        db.commit()
        if report_failure:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Email delivery is temporarily unavailable. Please try again.",
            ) from exc


def _create_patient_rows(db: Session, user: UserModel) -> None:
    if user.role != UserRole.patient:
        return
    patient = PatientModel(user_id=user.id, profile={})
    db.add(patient)
    db.flush()
    db.add_all(
        ConsentSettingModel(patient_id=patient.id, data_category=category.value, shared=False)
        for category in ConsentCategory
    )


@router.get("/registration")
def registration_status(db: Annotated[Session, Depends(get_db)]) -> dict[str, bool]:
    return {"registration_open": registration_enabled(db)}


@router.post(
    "/signup",
    response_model=AuthToken | SignupResponse,
    status_code=status.HTTP_201_CREATED,
    responses={202: {"model": SignupResponse}},
)
def signup(payload: SignupRequest, db: Annotated[Session, Depends(get_db)]):
    email = str(payload.email).strip().lower()
    invited = None
    if payload.invite_token:
        invited = _claim_challenge(db, payload.invite_token, "invite")
        if invited.recipient_email != email or invited.role not in {role.value for role in UserRole}:
            db.rollback()
            raise HTTPException(status_code=400, detail="This invitation is invalid or has expired.")
        role = UserRole(invited.role)
    else:
        if payload.role == UserRole.admin:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin accounts require an invitation.")
        if not registration_enabled(db):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="New account registration is closed.")
        role = payload.role

    try:
        user = UserModel(
            email=email,
            role=role.value,
            email_verified=bool(invited),
        )
        db.add(user)
        db.flush()
        db.add(UserCredentialModel(user_id=user.id, password_hash=hash_password(payload.password)))
        _create_patient_rows(db, user)

        if invited is None:
            raw_token = _new_challenge(db, purpose="verify_email", recipient_email=email, user_id=user.id)
        db.commit()
        db.refresh(user)
    except IntegrityError as exc:
        db.rollback()
        existing = db.scalar(select(UserModel.id).where(UserModel.email == email))
        if existing is not None:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already registered") from exc
        raise

    if invited is not None:
        return _auth_result(db, user)
    _deliver_challenge(db, email, "verify_email", raw_token, report_failure=True)
    return JSONResponse(
        status_code=status.HTTP_202_ACCEPTED,
        content=SignupResponse(message="Check your email for a verification link.").model_dump(),
    )


@router.post("/invitations", response_model=InvitationResponse, status_code=status.HTTP_202_ACCEPTED)
def create_invitation(
    payload: InvitationRequest,
    db: Annotated[Session, Depends(get_db)],
    _admin: Annotated[UserModel, Depends(require_roles(UserRole.admin))],
) -> InvitationResponse:
    email = str(payload.email).strip().lower()
    if db.scalar(select(UserModel.id).where(UserModel.email == email)):
        raise HTTPException(status_code=409, detail="An account with this email already exists.")
    token = _new_challenge(db, purpose="invite", recipient_email=email, role=payload.role.value)
    db.commit()
    _deliver_challenge(db, email, "invite", token, report_failure=True)
    return InvitationResponse(message="Invitation email queued for delivery.")


@router.post("/verify-email", response_model=AuthAcceptedResponse)
def verify_email(payload: TokenRequest, db: Annotated[Session, Depends(get_db)]) -> AuthAcceptedResponse:
    challenge = _claim_challenge(db, payload.token, "verify_email")
    user = db.get(UserModel, challenge.user_id) if challenge.user_id else None
    if user is None or not user.is_active:
        db.rollback()
        raise HTTPException(status_code=400, detail="This link is invalid or has expired.")
    user.email_verified = True
    db.commit()
    return AuthAcceptedResponse(message="Email verified. You can now sign in.")


@router.post("/verification/resend", response_model=AuthAcceptedResponse, status_code=status.HTTP_202_ACCEPTED)
def resend_verification(
    payload: ResendVerificationRequest,
    db: Annotated[Session, Depends(get_db)],
) -> AuthAcceptedResponse:
    email = str(payload.email).strip().lower()
    user = db.scalar(select(UserModel).where(UserModel.email == email))
    if user is not None and user.is_active and not user.email_verified and not _within_resend_cooldown(db, "verify_email", email):
        token = _new_challenge(db, purpose="verify_email", recipient_email=email, user_id=user.id)
        db.commit()
        _deliver_challenge(db, email, "verify_email", token, report_failure=False)
    return PUBLIC_ACCEPTED


@router.post("/password-reset/request", response_model=AuthAcceptedResponse, status_code=status.HTTP_202_ACCEPTED)
def request_password_reset(
    payload: PasswordResetRequest,
    db: Annotated[Session, Depends(get_db)],
) -> AuthAcceptedResponse:
    email = str(payload.email).strip().lower()
    user = db.scalar(select(UserModel).where(UserModel.email == email))
    if user is not None and user.is_active and not _within_resend_cooldown(db, "reset_password", email):
        token = _new_challenge(db, purpose="reset_password", recipient_email=email, user_id=user.id)
        db.commit()
        _deliver_challenge(db, email, "reset_password", token, report_failure=False)
    return PUBLIC_ACCEPTED


@router.post("/password-reset/confirm", response_model=AuthAcceptedResponse)
def confirm_password_reset(
    payload: PasswordResetConfirmRequest,
    db: Annotated[Session, Depends(get_db)],
) -> AuthAcceptedResponse:
    challenge = _claim_challenge(db, payload.token, "reset_password")
    user = db.get(UserModel, challenge.user_id) if challenge.user_id else None
    credential = None if user is None else db.get(UserCredentialModel, user.id)
    if user is None or credential is None or not user.is_active:
        db.rollback()
        raise HTTPException(status_code=400, detail="This link is invalid or has expired.")
    credential.password_hash = hash_password(payload.new_password)
    user.auth_version += 1
    db.execute(
        update(AuthTokenModel)
        .where(
            AuthTokenModel.user_id == user.id,
            AuthTokenModel.purpose == "reset_password",
            AuthTokenModel.consumed_at.is_(None),
        )
        .values(consumed_at=_now())
    )
    db.commit()
    return AuthAcceptedResponse(message="Password updated. Sign in with your new password.")


@router.post("/login", response_model=AuthToken)
def login(payload: LoginRequest, db: Annotated[Session, Depends(get_db)]) -> AuthToken:
    email = payload.email.strip().lower()
    user = db.scalar(select(UserModel).where(UserModel.email == email))
    credential = None if user is None else db.get(UserCredentialModel, user.id)
    if user is None or credential is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")

    verified, replacement = verify_and_rehash(payload.password, credential.password_hash)
    if not verified:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This account is unavailable.")
    if not user.email_verified:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Verify your email before signing in.")
    if replacement:
        credential.password_hash = replacement
        db.commit()
    return _auth_result(db, user)


@router.get("/me", response_model=User)
def me(
    user: Annotated[UserModel, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> User:
    return _identity(db, user)
