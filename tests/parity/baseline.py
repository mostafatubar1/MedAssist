"""Extract the historical compatibility fixture without installing it as application code."""

import io
import subprocess
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LEGACY_REVISION = "f389eb00de3c7782021648d67896122aea490a82"


def extract_legacy_source(destination):
    archive = subprocess.run(
        ["git", "archive", LEGACY_REVISION, "backend", "shared", "deploy/sqlite_handoff.py"],
        cwd=ROOT,
        stdout=subprocess.PIPE,
        check=True,
    )
    with tarfile.open(fileobj=io.BytesIO(archive.stdout)) as source:
        source.extractall(destination, filter="data")
