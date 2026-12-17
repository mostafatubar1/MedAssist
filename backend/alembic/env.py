from logging.config import fileConfig

from alembic import context
from sqlalchemy import create_engine, pool

from backend import models  # noqa: F401
from backend.config import DATABASE_URL
from backend.database import Base
from backend.forum import models as forum_models  # noqa: F401

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

database_url = config.attributes.get("database_url", DATABASE_URL)
target_metadata = Base.metadata


def run_migrations_offline() -> None:
    context.configure(url=database_url, target_metadata=target_metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    connectable = create_engine(database_url, poolclass=pool.NullPool)
    with connectable.begin() as connection:
        sqlite = connection.dialect.name == "sqlite"
        if sqlite:
            # Batch recreation needs FK enforcement disabled on this migration connection only.
            # Start a real transaction so a failed batch also rolls back changes to the schema.
            connection.exec_driver_sql("BEGIN IMMEDIATE")
            if connection.exec_driver_sql("PRAGMA foreign_key_check").first():
                raise RuntimeError("Database contains invalid foreign keys. Repair the database before upgrading.")
        context.configure(connection=connection, target_metadata=target_metadata)
        with context.begin_transaction():
            context.run_migrations()
        if sqlite and connection.exec_driver_sql("PRAGMA foreign_key_check").first():
            raise RuntimeError("Migration failed its foreign-key integrity check.")
    connectable.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
