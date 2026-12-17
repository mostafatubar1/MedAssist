"""Local-only account provisioning and doctor assignment helpers."""

from __future__ import annotations

import argparse
from getpass import getpass
from uuid import UUID

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.auth.security import hash_password
from backend.database import SessionLocal
from backend.models import PatientModel, UserCredentialModel, UserModel
from shared.python.schemas import SignupRequest, UserRole


def create_admin(db: Session, email: str, password: str) -> UserModel:
    try:
        payload = SignupRequest(email=email, password=password, role=UserRole.admin)
    except ValidationError:
        raise ValueError("Use a valid email and a password of 8 to 1024 characters.") from None
    if db.scalar(select(UserModel.id).where(UserModel.email == payload.email)):
        raise ValueError("An account with that email already exists.")
    user = UserModel(email=payload.email, role=UserRole.admin)
    encoded_password = hash_password(password)
    try:
        db.add(user)
        db.flush()
        db.add(UserCredentialModel(user_id=user.id, password_hash=encoded_password))
        db.commit()
        db.refresh(user)
    except IntegrityError as exc:
        db.rollback()
        raise ValueError("An account with that email already exists.") from exc
    return user


def assign_doctor(db: Session, patient_id: UUID, doctor_user_id: UUID) -> PatientModel:
    patient = db.get(PatientModel, patient_id)
    doctor = db.get(UserModel, doctor_user_id)
    if patient is None:
        raise ValueError("Patient profile was not found.")
    if doctor is None or doctor.role != "doctor":
        raise ValueError("The selected account is not a doctor.")
    patient.doctor_id = doctor.id
    db.commit()
    db.refresh(patient)
    return patient


def main() -> None:
    parser = argparse.ArgumentParser(description="Controlled local MedAssist account setup")
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("create-admin", help="Create an administrator account")
    create.add_argument("email")
    assign = commands.add_parser("assign-doctor", help="Assign a doctor to a patient profile")
    assign.add_argument("patient_id", type=UUID)
    assign.add_argument("doctor_user_id", type=UUID)
    args = parser.parse_args()

    try:
        with SessionLocal() as db:
            if args.command == "create-admin":
                password = getpass("New administrator password (minimum 8 characters): ")
                confirm = getpass("Confirm password: ")
                if password != confirm:
                    parser.error("Passwords do not match.")
                create_admin(db, args.email, password)
                print("Administrator created.")
            else:
                assign_doctor(db, args.patient_id, args.doctor_user_id)
                print("Doctor assignment saved.")
    except ValueError as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
