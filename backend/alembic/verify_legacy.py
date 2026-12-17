"""Check whether an unversioned SQLite database can be stamped at 0001_initial."""

from importlib import import_module
from pathlib import Path

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, inspect
from sqlalchemy.engine import Inspector, make_url

from backend.config import DATABASE_URL

LEGACY_REVISION = "backend.alembic.versions.0001_initial"


def table_signature(inspector: Inspector, table: str) -> tuple:
    columns = {
        column["name"]: (str(column["type"]), column["nullable"], column["default"])
        for column in inspector.get_columns(table)
    }
    keys = inspector.get_pk_constraint(table)
    indexes = inspector.get_indexes(table)
    unique = {tuple(row["column_names"]) for row in inspector.get_unique_constraints(table)}
    unique.update(tuple(row["column_names"]) for row in indexes if row["unique"])
    indexed = {tuple(row["column_names"]) for row in indexes}
    indexed.update(unique)
    foreign = {
        (tuple(row["constrained_columns"]), row["referred_table"], tuple(row["referred_columns"]),
         row["options"].get("ondelete"))
        for row in inspector.get_foreign_keys(table)
    }
    checks = {row["sqltext"] for row in inspector.get_check_constraints(table)}
    return columns, tuple(keys["constrained_columns"]), unique, indexed, foreign, checks


def verify_legacy(database_url: str) -> None:
    url = make_url(database_url)
    if url.get_backend_name() != "sqlite" or not url.database or not Path(url.database).is_file():
        raise ValueError("Set DATABASE_URL to an existing SQLite database file.")

    # Compare with the actual initial revision. SQLite's two representations of a
    # unique indexed column are both valid for old create_all installations.
    uri = Path(url.database).resolve().as_uri()
    old_engine = create_engine(url.set(database=uri, query={"mode": "ro", "uri": "true"}))
    reference = create_engine("sqlite://")
    try:
        with reference.begin() as seed, Operations.context(MigrationContext.configure(seed)):
            import_module(LEGACY_REVISION).upgrade()
        with old_engine.connect() as original, reference.connect() as seed:
            old, expected = inspect(original), inspect(seed)
            tables = set(expected.get_table_names())
            if set(old.get_table_names()) != tables:
                raise ValueError("Table inventory differs from the unversioned initial schema.")
            for table in sorted(tables):
                if table_signature(old, table) != table_signature(expected, table):
                    raise ValueError(f"Table {table} differs from the initial schema.")
            if original.exec_driver_sql("PRAGMA foreign_key_check").first():
                raise ValueError("Database contains invalid foreign keys.")
    finally:
        old_engine.dispose()
        reference.dispose()


if __name__ == "__main__":
    try:
        verify_legacy(DATABASE_URL)
    except ValueError as error:
        raise SystemExit(str(error)) from None
    print("Initial schema verified. Back up the database before stamping 0001_initial and upgrading.")
