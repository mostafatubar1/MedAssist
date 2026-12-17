"""Add account verification, question authorship, settings and clinician notes."""

import sqlalchemy as sa
from alembic import op

revision = "0003_phase_two"
down_revision = "0002_functional"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("email_verified", sa.Boolean(), server_default=sa.true(), nullable=False))
    op.add_column("users", sa.Column("is_active", sa.Boolean(), server_default=sa.true(), nullable=False))
    op.add_column("users", sa.Column("auth_version", sa.Integer(), server_default="0", nullable=False))
    op.create_table(
        "auth_tokens",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE")),
        sa.Column("purpose", sa.String(24), nullable=False),
        sa.Column("recipient_email", sa.String(320), nullable=False),
        sa.Column("role", sa.String(20)),
        sa.Column("token_hash", sa.String(64), unique=True, nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consumed_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_auth_tokens_user_id", "auth_tokens", ["user_id"])

    op.add_column("questions", sa.Column("author_id", sa.Uuid()))
    op.execute("UPDATE questions SET author_id = (SELECT user_id FROM patients WHERE patients.id = questions.patient_id)")
    with op.batch_alter_table("questions") as batch:
        batch.alter_column("author_id", existing_type=sa.Uuid(), nullable=False)
        batch.alter_column("patient_id", existing_type=sa.Uuid(), nullable=True)
        batch.drop_constraint("uq_questions_patient_request", type_="unique")
        batch.create_unique_constraint("uq_questions_author_request", ["author_id", "request_id"])
        batch.create_foreign_key("fk_questions_author_id", "users", ["author_id"], ["id"])
        batch.create_index("ix_questions_author_id", ["author_id"])

    op.add_column("answer_feedback", sa.Column("accuracy_concern", sa.Boolean(), server_default=sa.false(), nullable=False))
    op.add_column("answer_feedback", sa.Column("review", sa.String(20)))
    op.add_column("answer_feedback", sa.Column("reviewed_at", sa.DateTime(timezone=True)))
    op.execute("UPDATE answer_feedback SET accuracy_concern = true WHERE rating = 'accuracy-concern'")

    op.create_table(
        "system_settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("registration_open", sa.Boolean(), nullable=False),
        sa.Column("forum_posting", sa.Boolean(), nullable=False),
    )
    op.execute(sa.table("system_settings", sa.column("id"), sa.column("registration_open"), sa.column("forum_posting"))
               .insert().values(id=1, registration_open=True, forum_posting=True))
    op.create_table(
        "consultation_notes",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("patient_id", sa.Uuid(), sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("author_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("answer_id", sa.Uuid(), sa.ForeignKey("answers.id")),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ehr_document_id", sa.String(64)),
        sa.Column("export_started", sa.Boolean(), nullable=False),
    )
    op.create_index("ix_consultation_notes_patient_id", "consultation_notes", ["patient_id"])
    op.create_index("ix_consultation_notes_author_id", "consultation_notes", ["author_id"])
    op.execute(
        "INSERT INTO menu_items (id, parent_id, role, path, label, icon, position) "
        "VALUES ('doctor-questions', NULL, 'doctor', '/doctor/questions', 'My questions', 'spark', 4)"
    )
    op.execute(
        "INSERT INTO consent_settings (id, patient_id, data_category, shared) "
        "SELECT id, id, 'Consultation notes', false FROM patients"
    )


def downgrade() -> None:
    raise RuntimeError("Restore a verified pre-upgrade backup to return to Phase I.")
