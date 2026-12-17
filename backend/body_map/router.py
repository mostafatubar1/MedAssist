from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status

from backend.auth.dependencies import require_roles
from backend.models import UserModel
from shared.python.schemas import PainReport, PainReportCreate, UserRole

router = APIRouter(prefix="/api/body-map", tags=["body-map"])


@router.post("/pain-reports", response_model=PainReport, responses={501: {"description": "Feature stub"}})
def create_pain_report(
    payload: PainReportCreate,
    _user: Annotated[UserModel, Depends(require_roles(UserRole.patient, UserRole.doctor))],
):
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="Pain report delivery is unavailable.")
