from typing import Annotated

from fastapi import APIRouter, Depends

from backend.auth.dependencies import require_roles
from backend.models import UserModel
from shared.python.schemas import EvaluationStatus, UserRole

router = APIRouter(prefix="/api/eval", tags=["evaluation"])


@router.get("/status")
def evaluation_status(
    _user: Annotated[UserModel, Depends(require_roles(UserRole.admin))],
) -> EvaluationStatus:
    return EvaluationStatus(run=None)
