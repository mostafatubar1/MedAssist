from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException

from backend.auth.dependencies import require_roles
from backend.eval.results_reader import SummaryUnavailable, read_reviewed_summary
from backend.models import UserModel
from shared.python.schemas import EvaluationStatus, UserRole

router = APIRouter(prefix="/api/eval", tags=["evaluation"])


@router.get("/status")
def evaluation_status(
    _user: Annotated[UserModel, Depends(require_roles(UserRole.admin))],
) -> EvaluationStatus:
    try:
        return EvaluationStatus(run=read_reviewed_summary())
    except SummaryUnavailable:
        raise HTTPException(status_code=503, detail="Reviewed evaluation summary is unavailable.") from None
