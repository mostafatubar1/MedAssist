"""Build and serve a disposable legacy baseline using purely synthetic data."""

# ruff: noqa: E402 -- isolate configuration before importing the legacy app.
import json
import os
import sys
from pathlib import Path
from uuid import UUID

directory = Path(sys.argv[1]).resolve()
directory.mkdir(mode=0o700, parents=True, exist_ok=True)
database = directory / "baseline.db"
os.environ.update(
    DATABASE_URL=f"sqlite:///{database}",
    JWT_SECRET="synthetic-migration-only-secret-no-production",
    JWT_EXPIRE_MINUTES="120",
    GROQ_API_KEY="",
    RAG_INDEX_PATH=str(directory / "absent.npz"),
    RAG_MODEL_CACHE=str(directory / "model-cache"),
    RAG_MIN_SCORE="",
    AUTH_EMAIL_MODE="local",
    AUTH_MAILBOX_DIR=str(directory / "mailbox"),
    AUTH_PUBLIC_ORIGIN="http://localhost:5173",
    CORS_ORIGINS="http://localhost:5173,http://127.0.0.1:5173",
    FHIR_BASE_URL="",
    FHIR_PATIENT_MAP="{}",
    FHIR_BEARER_TOKEN="",
)

from alembic import command
from alembic.config import Config

from backend.auth.security import hash_password
from backend.database import SessionLocal
from backend.main import app
from backend.models import (
    AnswerModel,
    ConsentSettingModel,
    PatientModel,
    QuestionModel,
    UserCredentialModel,
    UserModel,
)
from backend.rag_core.router import get_generator, get_index_loader
from shared.python.schemas import ConsentCategory

SCENARIO = json.loads((Path(__file__).parent / "scenarios/actors.json").read_text())
ACTORS = SCENARIO["actors"]
SOURCE = {
    "chunk_id": "fixture-polygon",
    "title": "Synthetic geometry",
    "url": "https://example.com/geometry",
    "snippet": "A polygon is a closed shape.",
}
QUESTION = "What is a polygon?"
ANSWER = "A polygon is a closed shape. [1]"


class SyntheticIndex:
    def search(self, question, region_labels=()):
        if question == QUESTION:
            return [{**SOURCE, "text": SOURCE["snippet"]}]
        return []


app.dependency_overrides[get_index_loader] = lambda: SyntheticIndex
app.dependency_overrides[get_generator] = lambda: lambda *_, **__: (ANSWER, [SOURCE])


def build():
    if database.exists():
        raise RuntimeError("Choose a fresh disposable fixture directory.")
    command.upgrade(Config("backend/alembic.ini"), "head")
    password_hash = hash_password(SCENARIO["password"])
    with SessionLocal() as db:
        for actor in ACTORS.values():
            user_id = UUID(actor["id"])
            db.add(UserModel(id=user_id, email=actor["email"], role=actor["role"]))
            db.flush()
            db.add(UserCredentialModel(user_id=user_id, password_hash=password_hash))
        for key, doctor in (("patient", "doctor"), ("otherPatient", "otherDoctor")):
            actor = ACTORS[key]
            patient_id = UUID(actor["patientId"])
            db.add(
                PatientModel(
                    id=patient_id,
                    user_id=UUID(actor["id"]),
                    doctor_id=UUID(ACTORS[doctor]["id"]),
                    profile={"name": "Synthetic Patient" if key == "patient" else "Second Patient"},
                )
            )
            db.flush()
            for category in ConsentCategory:
                db.add(ConsentSettingModel(patient_id=patient_id, data_category=category, shared=True))
        question_id = UUID(SCENARIO["questionId"])
        db.add(
            QuestionModel(
                id=question_id,
                author_id=UUID(ACTORS["patient"]["id"]),
                patient_id=UUID(ACTORS["patient"]["patientId"]),
                doctor_id=UUID(ACTORS["doctor"]["id"]),
                text=QUESTION,
                category="Symptoms",
                status="answered",
            )
        )
        db.flush()
        db.add(AnswerModel(id=UUID(SCENARIO["answerId"]), question_id=question_id, text=ANSWER, sources=[SOURCE]))
        db.commit()


if __name__ == "__main__":
    if sys.argv[2] == "build":
        build()
    elif sys.argv[2] == "openapi":
        print(json.dumps(app.openapi(), indent=2, ensure_ascii=False, sort_keys=True))
    elif sys.argv[2] == "serve":
        import uvicorn

        uvicorn.run(app, host="127.0.0.1", port=int(sys.argv[3]), access_log=False)
