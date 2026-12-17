"""add patient assignments, question lifecycle, feedback and role menus

Revision ID: 0002_functional
Revises: 0001_initial
"""

from __future__ import annotations

from uuid import uuid4

import sqlalchemy as sa
from alembic import op

revision = "0002_functional"
down_revision = "0001_initial"
branch_labels = None
depends_on = None

CONSENT_CATEGORIES = ("Conversation history", "Body map reports", "Profile information")
MENU = (
    ("patient-chat", None, "patient", "chat", "Chatbot", "chat", 1),
    ("patient-forum", None, "patient", "forum", "Community", "user", 2),
    ("patient-consent", None, "patient", "consent", "Settings", "settings", 3),
    ("patient-body-map", "patient-chat", "patient", "body-map", "Body map", "body", 1),
    ("doctor-dashboard", None, "doctor", "dashboard", "Triage queue", "dashboard", 1),
    ("doctor-chat", None, "doctor", "chat", "Patient threads", "chat", 2),
    ("doctor-forum", None, "doctor", "forum", "Community", "user", 3),
    ("admin-dashboard", None, "admin", "dashboard", "Operations", "dashboard", 1),
    ("admin-security", None, "admin", "security", "Security console", "audit", 2),
    ("admin-forum", None, "admin", "forum", "Forum moderation", "chat", 3),
    ("admin-evaluation", None, "admin", "evaluation", "RAG evaluation", "evaluation", 4),
)


def consent_table() -> sa.TableClause:
    return sa.table(
        "consent_settings",
        sa.column("id", sa.Uuid()),
        sa.column("patient_id", sa.Uuid()),
        sa.column("data_category", sa.String()),
        sa.column("shared", sa.Boolean()),
    )


def backfill_consents(connection: sa.Connection, consents: sa.TableClause) -> None:
    seen = {}
    redundant = []
    for row in connection.execute(sa.select(consents).order_by(consents.c.id)):
        key = (row.patient_id, row.data_category)
        if key in seen:
            if seen[key] != row.shared:
                raise RuntimeError("Conflicting duplicate consent settings require review before upgrading.")
            redundant.append(row.id)
        else:
            seen[key] = row.shared

    if redundant:
        connection.execute(sa.delete(consents).where(consents.c.id.in_(redundant)))

    patients = sa.table("patients", sa.column("id", sa.Uuid()))
    missing = [
        {"id": uuid4(), "patient_id": patient_id, "data_category": category, "shared": False}
        for patient_id in connection.scalars(sa.select(patients.c.id))
        for category in CONSENT_CATEGORIES
        if (patient_id, category) not in seen
    ]
    if missing:
        connection.execute(sa.insert(consents), missing)


def has_legacy_index(inspector: sa.Inspector, table: str, column: str) -> bool:
    # The old create_all schema indexed this column uniquely. 0001 used
    # an ordinary index alongside a unique constraint.
    return any(index["name"] == f"ix_{table}_{column}" and index["unique"] for index in inspector.get_indexes(table))


def normalize_legacy_index(inspector: sa.Inspector, batch, table: str, column: str) -> None:
    index = f"ix_{table}_{column}"
    batch.drop_index(index)
    batch.create_index(index, [column])
    if not any(constraint["column_names"] == [column] for constraint in inspector.get_unique_constraints(table)):
        batch.create_unique_constraint(f"uq_{table}_{column}", [column])


def upgrade() -> None:
    if op.get_context().as_sql:
        raise RuntimeError("0002 requires an online migration to backfill existing records.")
    connection = op.get_bind()
    inspector = sa.inspect(connection)

    backfill_consents(connection, consent_table())
    with op.batch_alter_table("consent_settings") as batch:
        batch.create_unique_constraint("uq_consent_patient_category", ["patient_id", "data_category"])

    if has_legacy_index(inspector, "users", "email"):
        with op.batch_alter_table("users") as batch:
            normalize_legacy_index(inspector, batch, "users", "email")

    with op.batch_alter_table("patients") as batch:
        if has_legacy_index(inspector, "patients", "user_id"):
            normalize_legacy_index(inspector, batch, "patients", "user_id")
        batch.add_column(sa.Column("doctor_id", sa.Uuid(), nullable=True))
        batch.create_foreign_key("fk_patients_doctor_id_users", "users", ["doctor_id"], ["id"])
        batch.create_index("ix_patients_doctor_id", ["doctor_id"])

    op.add_column("questions", sa.Column("request_id", sa.Uuid(), nullable=True))
    op.add_column("questions", sa.Column("category", sa.String(32), nullable=True))
    op.add_column("questions", sa.Column("reason", sa.String(255), nullable=True))
    questions = sa.table("questions", sa.column("id", sa.Uuid()), sa.column("request_id", sa.Uuid()))
    updates = [
        {"question_id": question_id, "new_request_id": uuid4()}
        for question_id in connection.scalars(sa.select(questions.c.id))
    ]
    if updates:
        connection.execute(
            sa.update(questions)
            .where(questions.c.id == sa.bindparam("question_id", type_=sa.Uuid()))
            .values(request_id=sa.bindparam("new_request_id", type_=sa.Uuid())),
            updates,
        )
    with op.batch_alter_table("questions") as batch:
        batch.alter_column("request_id", existing_type=sa.Uuid(), nullable=False)
        batch.create_unique_constraint("uq_questions_patient_request", ["patient_id", "request_id"])

    with op.batch_alter_table("answers") as batch:
        if has_legacy_index(inspector, "answers", "question_id"):
            normalize_legacy_index(inspector, batch, "answers", "question_id")
        batch.alter_column("grounding_confidence", existing_type=sa.Float(), nullable=True)

    op.create_table(
        "answer_feedback",
        sa.Column("answer_id", sa.Uuid(), sa.ForeignKey("answers.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("rating", sa.String(20), nullable=False),
        sa.CheckConstraint(
            "rating IN ('helpful', 'not-helpful', 'accuracy-concern')", name="ck_feedback_rating"
        ),
    )
    menu_items = op.create_table(
        "menu_items",
        sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("parent_id", sa.String(40), sa.ForeignKey("menu_items.id"), nullable=True),
        sa.Column("role", sa.String(20), nullable=False),
        sa.Column("path", sa.String(80), nullable=False),
        sa.Column("label", sa.String(80), nullable=False),
        sa.Column("icon", sa.String(20), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.UniqueConstraint("role", "path", name="uq_menu_role_path"),
    )
    op.bulk_insert(menu_items, [
        {
            "id": item_id, "parent_id": parent_id, "role": role, "path": f"/{role}/{page}",
            "label": label, "icon": icon, "position": position,
        }
        for item_id, parent_id, role, page, label, icon, position in MENU
    ])


def downgrade() -> None:
    if op.get_context().as_sql:
        raise RuntimeError("0002 requires an online migration to check existing records.")
    connection = op.get_bind()
    answers = sa.table("answers", sa.column("grounding_confidence", sa.Float()))
    if connection.scalar(sa.select(sa.literal(1)).select_from(answers).where(
        answers.c.grounding_confidence.is_(None),
    ).limit(1)):
        raise RuntimeError("Unscored answers require the Phase II schema. Use the verified backup to roll back.")

    op.drop_table("menu_items")
    op.drop_table("answer_feedback")
    with op.batch_alter_table("answers") as batch:
        batch.alter_column("grounding_confidence", existing_type=sa.Float(), nullable=False)
    with op.batch_alter_table("questions") as batch:
        batch.drop_constraint("uq_questions_patient_request", type_="unique")
        batch.drop_column("request_id")
        batch.drop_column("category")
        batch.drop_column("reason")
    with op.batch_alter_table("patients") as batch:
        batch.drop_index("ix_patients_doctor_id")
        batch.drop_constraint("fk_patients_doctor_id_users", type_="foreignkey")
        batch.drop_column("doctor_id")
    with op.batch_alter_table("consent_settings") as batch:
        batch.drop_constraint("uq_consent_patient_category", type_="unique")
