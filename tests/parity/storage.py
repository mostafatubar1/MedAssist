"""Exercise Doctrine adoption against fresh, populated and divergent disposable SQLite files."""

import json
import os
import sqlite3
import subprocess
import sys
import tempfile
from contextlib import closing
from pathlib import Path

from baseline import ROOT, extract_legacy_source

LEDGERS = {"alembic_version", "doctrine_migration_versions", "consultation_export_charts"}


def app_data(path):
    from deploy.sqlite_handoff import read_only, verify

    with read_only(path) as connection:
        verify(connection)
        tables = [
            name
            for (name,) in connection.execute("SELECT name FROM sqlite_schema WHERE type = 'table'")
            if name not in LEDGERS and not name.startswith("sqlite_")
        ]
        return {
            table: sorted(connection.execute('SELECT * FROM "' + table.replace('"', '""') + '"'), key=repr)
            for table in tables
        }


def php(path, action, expect=0):
    env = {**os.environ, "DATABASE_URL": f"sqlite:///{path}", "MEDASSIST_CACHE_DIR": str(path.parent / "cache")}
    result = subprocess.run(
        ["php", "web/bin/console", "medassist:database", action], env=env, cwd=ROOT, text=True, capture_output=True
    )
    assert result.returncode == expect, (action, result.returncode, result.stdout, result.stderr)


def compare_populated(directory, revision, legacy_source):
    from alembic import command
    from alembic.config import Config
    from backend.tests.test_migrations import legacy_data
    from deploy.sqlite_handoff import backup, read_only, upgrade
    from sqlalchemy import create_engine

    source = directory / f"{revision}.db"
    saved = directory / f"{revision}-backup.db"
    candidate = directory / f"{revision}-candidate.db"
    url = f"sqlite:///{source}"
    config = Config(str(legacy_source / "backend/alembic.ini"))
    config.attributes["database_url"] = url
    command.upgrade(config, "0001_initial")
    engine = create_engine(url)
    ids = legacy_data(engine)
    command.upgrade(config, revision)
    if revision == "0005_directory":
        with engine.begin() as connection:
            connection.exec_driver_sql(
                "INSERT INTO answer_feedback (answer_id, rating, accuracy_concern) VALUES (?, 'helpful', 1)",
                (ids["answer"],),
            )
            connection.exec_driver_sql("UPDATE system_settings SET forum_posting = 0 WHERE id = 1")
    engine.dispose()
    source_before = app_data(source)
    backup(source, saved)
    backup(saved, candidate)
    assert app_data(candidate) == app_data(saved) == source_before
    upgrade(candidate, saved)
    before = app_data(candidate)
    php(candidate, "adopt")
    php(candidate, "adopt")
    php(candidate, "migrate")
    php(candidate, "adopt")
    assert app_data(candidate) == before
    assert app_data(source) == source_before == app_data(saved)
    with read_only(candidate) as connection:
        assert connection.execute("SELECT version_num FROM alembic_version").fetchall() == [("0006_feedback_triage",)]
        answer = connection.execute("SELECT sources FROM answers WHERE id = ?", (ids["answer"],)).fetchone()
        assert json.loads(answer[0]) == [{"title": "Source", "url": "https://example.org"}]
        linked = connection.execute(
            "SELECT author_id, patient_id FROM questions WHERE id = ?", (ids["question"],)
        ).fetchone()
        assert linked == (ids["user"], ids["patient"])
        if revision == "0005_directory":
            version = connection.execute(
                "SELECT version FROM answer_feedback WHERE answer_id = ?", (ids["answer"],)
            ).fetchone()[0]
            assert len(version) == 32 and int(version, 16)
            assert connection.execute("SELECT forum_posting FROM system_settings WHERE id = 1").fetchone() == (0,)
    return candidate


def main():
    with tempfile.TemporaryDirectory(prefix="medassist-storage-") as temporary:
        directory = Path(temporary)
        legacy_source = directory / "legacy-source"
        legacy_source.mkdir()
        extract_legacy_source(legacy_source)
        sys.path.insert(0, str(legacy_source))
        os.chdir(legacy_source)

        from deploy.sqlite_handoff import backup, read_only, verify

        fresh = directory / "fresh.db"
        php(fresh, "adopt", expect=1)
        assert not fresh.exists()
        php(fresh, "fresh")
        php(fresh, "fresh", expect=1)
        with read_only(fresh) as connection:
            verify(connection)
            assert connection.execute("SELECT 1 FROM sqlite_schema WHERE name = 'alembic_version'").fetchone() is None
        for revision in ["0002_functional", "0005_directory", "0006_feedback_triage"]:
            candidate = compare_populated(directory, revision, legacy_source)
        divergent = directory / "divergent.db"
        backup(candidate, divergent)
        with closing(sqlite3.connect(divergent)) as connection, connection:
            connection.execute("ALTER TABLE users ADD COLUMN unexpected TEXT")
        php(divergent, "adopt", expect=1)
    print(
        "Verified fresh, populated 0002/0005/0006 and divergent SQLite fixtures, repeat adoption, and backup restore."
    )


if __name__ == "__main__":
    main()
