"""Export deterministic application DDL and seeds from a disposable Alembic 0006 fixture."""

import json
import sqlite3
import sys
from pathlib import Path

database = Path(sys.argv[1]).resolve(strict=True)
with sqlite3.connect(database.as_uri() + "?mode=ro", uri=True) as connection:
    assert connection.execute("SELECT version_num FROM alembic_version").fetchall() == [("0006_feedback_triage",)]
    schema = connection.execute("""
        SELECT type, name, sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'
        AND name != 'alembic_version' ORDER BY type DESC, name
    """).fetchall()
    connection.row_factory = sqlite3.Row
    menus = [dict(row) for row in connection.execute("SELECT * FROM menu_items ORDER BY id")]
    seeds = [dict(row) for row in connection.execute("SELECT * FROM system_settings ORDER BY id")]
    print(json.dumps({"schema": schema, "menu_items": menus, "system_settings": seeds}, indent=2))
