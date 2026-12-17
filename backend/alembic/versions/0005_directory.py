"""Add managed directory labels and reversible archives."""

import sqlalchemy as sa
from alembic import op

revision = "0005_directory"
down_revision = "0004_forum"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("display_name", sa.String(80)))
    op.add_column("users", sa.Column("archived_at", sa.DateTime(timezone=True)))


def downgrade() -> None:
    op.drop_column("users", "archived_at")
    op.drop_column("users", "display_name")
