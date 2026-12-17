from sqlalchemy.orm import Session

from backend.models import SystemSettingsModel


def registration_enabled(db: Session) -> bool:
    settings = db.get(SystemSettingsModel, 1)
    return settings is None or settings.registration_open


def forum_posting_enabled(db: Session) -> bool:
    settings = db.get(SystemSettingsModel, 1)
    return settings is None or settings.forum_posting
