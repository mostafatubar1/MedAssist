from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import MetaData, Table, UniqueConstraint, create_engine, inspect, select

from backend.alembic.verify_legacy import verify_legacy


def database_at(tmp_path, revision):
    url = f"sqlite:///{tmp_path / 'migration.db'}"
    config = Config("backend/alembic.ini")
    config.attributes["database_url"] = url
    command.upgrade(config, revision)
    return config, create_engine(url)


def legacy_data(engine, *, conflicting_consent=False):
    ids = {key: uuid4().hex for key in ("user", "patient", "question", "answer", "consent", "duplicate")}
    timestamp = "2025-10-01 10:00:00"
    with engine.begin() as connection:
        connection.exec_driver_sql(
            "INSERT INTO users (id, email, role, created_at) VALUES (?, ?, 'patient', ?)",
            (ids["user"], "legacy@example.com", timestamp),
        )
        connection.exec_driver_sql(
            "INSERT INTO user_credentials (user_id, password_hash) VALUES (?, 'legacy-hash')", (ids["user"],)
        )
        connection.exec_driver_sql(
            "INSERT INTO patients (id, user_id, profile, created_at) VALUES (?, ?, '{}', ?)",
            (ids["patient"], ids["user"], timestamp),
        )
        connection.exec_driver_sql(
            "INSERT INTO questions (id, patient_id, text, status, created_at) VALUES (?, ?, 'Question', 'answered', ?)",
            (ids["question"], ids["patient"], timestamp),
        )
        connection.exec_driver_sql(
            "INSERT INTO answers (id, question_id, text, sources, grounding_confidence, created_at) "
            "VALUES (?, ?, 'Answer', '[{\"title\":\"Source\",\"url\":\"https://example.org\"}]', 0.8, ?)",
            (ids["answer"], ids["question"], timestamp),
        )
        connection.exec_driver_sql(
            "INSERT INTO consent_settings (id, patient_id, data_category, shared) VALUES (?, ?, 'Conversation history', 1)",
            (ids["consent"], ids["patient"]),
        )
        connection.exec_driver_sql(
            "INSERT INTO consent_settings (id, patient_id, data_category, shared) VALUES (?, ?, 'Conversation history', ?)",
            (ids["duplicate"], ids["patient"], int(not conflicting_consent)),
        )
    return ids


def test_upgrade_legacy_rows_preserves_links_and_adds_safe_defaults(tmp_path):
    config, engine = database_at(tmp_path, "0001_initial")
    ids = legacy_data(engine)
    command.upgrade(config, "head")
    command.check(config)

    metadata = MetaData()
    answer_table = Table("answers", metadata, autoload_with=engine)
    with engine.connect() as connection:
        credential = connection.exec_driver_sql("SELECT * FROM user_credentials").one()
        assert tuple(credential) == (ids["user"], "legacy-hash")
        patient = connection.exec_driver_sql("SELECT id, user_id, doctor_id FROM patients").one()
        assert tuple(patient) == (ids["patient"], ids["user"], None)
        question = connection.exec_driver_sql(
            "SELECT id, patient_id, author_id, request_id, category, status FROM questions"
        ).one()
        assert question.id == ids["question"] and question.patient_id == ids["patient"]
        assert question.author_id == ids["user"]
        assert tuple(connection.exec_driver_sql(
            "SELECT email_verified, is_active, auth_version FROM users WHERE id = ?", (ids["user"],),
        ).one()) == (1, 1, 0)
        assert len(question.request_id) == 32
        assert question.category is None and question.status == "answered"
        answer = connection.execute(select(answer_table)).one()
        assert answer.id == ids["answer"] and answer.question_id == ids["question"]
        assert answer.sources == [{"title": "Source", "url": "https://example.org"}]
        consents = dict(connection.exec_driver_sql("SELECT data_category, shared FROM consent_settings").all())
        assert consents == {"Conversation history": 1, "Body map reports": 0, "Profile information": 0,
                            "Consultation notes": 0}
        assert connection.exec_driver_sql("SELECT COUNT(*) FROM menu_items").scalar_one() == 12
        assert connection.exec_driver_sql("PRAGMA foreign_key_check").first() is None


def test_conflicting_duplicate_consent_stops_upgrade_and_preserves_rows(tmp_path):
    config, engine = database_at(tmp_path, "0001_initial")
    legacy_data(engine, conflicting_consent=True)

    with pytest.raises(RuntimeError, match="Conflicting duplicate consent"):
        command.upgrade(config, "head")

    assert "menu_items" not in inspect(engine).get_table_names()
    with engine.connect() as connection:
        assert connection.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one() == "0001_initial"
        assert connection.exec_driver_sql("SELECT COUNT(*) FROM consent_settings").scalar_one() == 2


def test_unversioned_initial_layout_checked_before_stamp(tmp_path):
    _, original = database_at(tmp_path, "0001_initial")
    schema = MetaData()
    schema.reflect(original)
    schema.remove(schema.tables["alembic_version"])
    for name, column in (("users", "email"), ("patients", "user_id"), ("answers", "question_id")):
        table = schema.tables[name]
        table.constraints.difference_update(
            constraint for constraint in table.constraints.copy() if isinstance(constraint, UniqueConstraint)
        )
        next(index for index in table.indexes if index.name == f"ix_{name}_{column}").unique = True
    url = f"sqlite:///{tmp_path / 'unversioned.db'}"
    engine = create_engine(url)
    schema.create_all(engine)
    legacy_data(engine)

    config = Config("backend/alembic.ini")
    config.attributes["database_url"] = url
    verify_legacy(url)
    command.stamp(config, "0001_initial")
    command.upgrade(config, "head")
    command.check(config)
    with engine.connect() as connection:
        assert connection.exec_driver_sql("SELECT COUNT(*) FROM patients").scalar_one() == 1


def test_unversioned_layout_mismatch_stops_review(tmp_path):
    config, engine = database_at(tmp_path, "0001_initial")
    with engine.begin() as connection:
        connection.exec_driver_sql("DROP TABLE alembic_version")
        connection.exec_driver_sql("ALTER TABLE patients ADD COLUMN unexpected INTEGER")
    with pytest.raises(ValueError, match="Table patients differs"):
        verify_legacy(config.attributes["database_url"])


def test_feedback_triage_migrates_existing_feedback_without_counting_legacy_judgments(tmp_path):
    config, engine = database_at(tmp_path, "0001_initial")
    ids = legacy_data(engine)
    command.upgrade(config, "0005_directory")
    with engine.begin() as connection:
        connection.exec_driver_sql(
            "INSERT INTO answer_feedback (answer_id, rating, accuracy_concern, review, reviewed_at) "
            "VALUES (?, 'helpful', 1, 'correct', '2026-01-01 00:00:00')", (ids["answer"],),
        )
    command.upgrade(config, "head")
    command.check(config)
    with engine.connect() as connection:
        feedback = connection.exec_driver_sql(
            "SELECT answer_id, rating, accuracy_concern, review, version FROM answer_feedback",
        ).one()
        assert feedback[:4] == (ids["answer"], "helpful", 1, "correct")
        assert len(feedback.version) == 32
        assert connection.exec_driver_sql("SELECT COUNT(*) FROM answer_triage").scalar_one() == 0
        assert connection.exec_driver_sql("PRAGMA foreign_key_check").first() is None
