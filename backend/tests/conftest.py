import os
import shutil
from email import policy
from email.parser import BytesParser
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import parse_qs, urlsplit

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

_test_directory = TemporaryDirectory(prefix="medassist-tests-")
_database = Path(_test_directory.name) / "test.db"
os.environ["DATABASE_URL"] = f"sqlite:///{_database}"
os.environ["JWT_SECRET"] = "test-secret-only-at-least-32-bytes-long"
os.environ["GROQ_API_KEY"] = ""
os.environ["RAG_INDEX_PATH"] = str(Path(_test_directory.name) / "absent.npz")
os.environ["RAG_MODEL_CACHE"] = str(Path(_test_directory.name) / "model-cache")
os.environ["RAG_MIN_SCORE"] = ""
os.environ["AUTH_EMAIL_MODE"] = "local"
os.environ["AUTH_MAILBOX_DIR"] = str(Path(_test_directory.name) / "mailbox")

from backend.database import SessionLocal, engine
from backend.main import app


@pytest.fixture(scope="session")
def migrated_template():
    template_path = Path(_test_directory.name) / "template.db"
    config = Config("backend/alembic.ini")
    config.attributes["database_url"] = f"sqlite:///{template_path}"
    command.upgrade(config, "head")
    return template_path


@pytest.fixture(autouse=True)
def clean_database(migrated_template):
    engine.dispose()
    shutil.copyfile(migrated_template, _database)
    yield
    engine.dispose()


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def db():
    with SessionLocal() as session:
        yield session

def register_verified(client, payload):
    response = client.post("/api/auth/signup", json=payload)
    assert response.status_code == 202, response.text
    mailbox = Path(os.environ["AUTH_MAILBOX_DIR"])
    mail = max(mailbox.glob("*.eml"), key=lambda path: path.stat().st_mtime_ns)
    message = BytesParser(policy=policy.default).parsebytes(mail.read_bytes())
    body = message.get_body(preferencelist=("plain",)).get_content().strip()
    url = body.split()[-1]
    token = parse_qs(urlsplit(url).query)["token"][0]
    verify = client.post("/api/auth/verify-email", json={"token": token})
    assert verify.status_code == 200, verify.text
    login = client.post("/api/auth/login", json={key: payload[key] for key in ("email", "password")})
    assert login.status_code == 200, login.text
    return login
