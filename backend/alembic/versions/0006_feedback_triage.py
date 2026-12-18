"""Keep answer triage independent of feedback edits."""

from uuid import uuid4

import sqlalchemy as sa
from alembic import op

revision = "0006_feedback_triage"
down_revision = "0005_directory"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("answer_feedback", sa.Column("version", sa.Uuid(), nullable=True))
    feedback = sa.table("answer_feedback", sa.column("answer_id", sa.Uuid()), sa.column("version", sa.Uuid()))
    connection = op.get_bind()
    ids = connection.execute(sa.select(feedback.c.answer_id)).scalars().all()
    for answer_id in ids:
        connection.execute(feedback.update().where(feedback.c.answer_id == answer_id).values(version=uuid4()))
    with op.batch_alter_table("answer_feedback") as batch:
        batch.alter_column("version", existing_type=sa.Uuid(), nullable=False)

    op.create_table(
        "answer_triage",
        sa.Column("answer_id", sa.Uuid(), sa.ForeignKey("answers.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("feedback_version", sa.Uuid(), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("status IN ('referred', 'resolved')", name="ck_answer_triage_status"),
    )


def downgrade():
    op.drop_table("answer_triage")
    with op.batch_alter_table("answer_feedback") as batch:
        batch.drop_column("version")
