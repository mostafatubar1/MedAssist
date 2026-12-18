"""Prepare and verify a PHP candidate from a stopped legacy SQLite database."""

import argparse
import os
import sqlite3
import subprocess
import tempfile
from contextlib import closing
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory

from backend.alembic.verify_legacy import verify_legacy

ROOT = Path(__file__).resolve().parents[1]


def read_only(path):
    return closing(sqlite3.connect(path.resolve(strict=True).as_uri() + "?mode=ro", uri=True))


def verify(connection):
    if connection.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
        raise ValueError("SQLite integrity check failed.")
    if connection.execute("PRAGMA foreign_key_check").fetchone() is not None:
        raise ValueError("SQLite foreign-key check failed.")


def backup(source, destination):
    descriptor = os.open(destination, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    os.close(descriptor)
    with read_only(source) as original, closing(sqlite3.connect(destination)) as saved:
        original.backup(saved)
        verify(saved)


def upgrade(candidate, saved):
    url = f"sqlite:///{candidate}"
    config = Config(str(ROOT / "backend/alembic.ini"))
    config.attributes["database_url"] = url
    revisions = {revision.revision for revision in ScriptDirectory.from_config(config).walk_revisions()}
    with read_only(candidate) as connection:
        marker = connection.execute("SELECT 1 FROM sqlite_schema WHERE name = 'alembic_version'").fetchone()
        stored = connection.execute("SELECT version_num FROM alembic_version").fetchall() if marker else None
    if stored is None:
        verify_legacy(f"sqlite:///{saved}")
        verify_legacy(url)
        command.stamp(config, "0001_initial")
    elif len(stored) != 1 or stored[0][0] not in revisions:
        raise ValueError("Unexpected Alembic revision. Review the backup and schema.")
    if stored != [("0006_feedback_triage",)]:
        command.upgrade(config, "0006_feedback_triage")
    with read_only(candidate) as connection:
        verify(connection)


def doctrine(candidate):
    with tempfile.TemporaryDirectory(prefix="medassist-adoption-cache-") as cache:
        env = {**os.environ, "DATABASE_URL": f"sqlite:///{candidate}", "MEDASSIST_CACHE_DIR": cache}
        for action in ("adopt", "migrate"):
            subprocess.run(["php", "web/bin/console", "medassist:database", action], cwd=ROOT, env=env, check=True)


def prepare(source, saved, candidate):
    source = source.resolve(strict=True)
    saved = saved.resolve()
    candidate = candidate.resolve()
    if len({source, saved, candidate}) != 3 or saved.exists() or candidate.exists():
        raise ValueError("Choose separate unused backup and candidate paths.")
    backup(source, saved)
    # Exercise the restore procedure as we create the isolated migration candidate.
    backup(saved, candidate)
    upgrade(candidate, saved)
    doctrine(candidate)
    with read_only(candidate) as connection:
        verify(connection)
    print("Verified backup retained and compatible PHP candidate prepared.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("source", "backup", "candidate"):
        parser.add_argument(field, type=Path)
    args = parser.parse_args()
    try:
        prepare(args.source, args.backup, args.candidate)
    except (OSError, sqlite3.Error, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
