"""Exercise all frozen operations on two isolated seeded stacks and validate their JSON."""

import argparse
import json
import re
from email import policy
from email.parser import BytesParser
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from uuid import UUID, uuid4

import httpx
from jsonschema import Draft202012Validator, FormatChecker

ROOT = Path(__file__).resolve().parents[2]
SPEC = json.loads((ROOT / "contracts/public.openapi.json").read_text())
FIXTURE = json.loads((Path(__file__).parent / "scenarios/actors.json").read_text())
PATHS = SPEC["paths"]
KNOWN_IDS = {
    value for item in FIXTURE["actors"].values() for key, value in item.items() if key.endswith("Id") or key == "id"
} | {FIXTURE["questionId"], FIXTURE["answerId"]}
UUID_PATTERN = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
DATE_PATTERN = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|\+00:00)")


class Journey:
    def __init__(self, url, mailbox):
        if urlsplit(url).hostname not in {"127.0.0.1", "localhost"}:
            raise ValueError("Parity runner requires a disposable loopback server.")
        self.client = httpx.Client(base_url=url, trust_env=False, timeout=12)
        self.mailbox = mailbox
        self.tokens = {}
        self.steps = []

    def mail(self, before, field="token"):
        files = set(self.mailbox.glob("*.eml")) - before
        assert len(files) == 1, "Expected one synthetic outbox message"
        mail = BytesParser(policy=policy.default).parsebytes(next(iter(files)).read_bytes())
        url = mail.get_body(preferencelist=("plain",)).get_content().strip().split()[-1]
        return parse_qs(urlsplit(url).query)[field][0]

    def step(self, method, template, status, *, actor=None, body=None, params=None, **segments):
        path = template.format(**segments)
        operation = PATHS[template][method.lower()]
        headers = {"Authorization": f"Bearer {self.tokens[actor]}"} if actor else {}
        response = self.client.request(method, path, headers=headers, json=body, params=params)
        assert response.status_code == status, (
            method,
            template,
            actor,
            status,
            response.status_code,
            response.text[:300],
        )
        if status == 204:
            assert response.content == b"", (method, template, "204 must be empty")
            data = None
        else:
            assert response.headers["Content-Type"].startswith("application/json"), (method, template)
            data = response.json()
            schema = (
                operation["responses"].get(str(status), {}).get("content", {}).get("application/json", {}).get("schema")
            )
            if schema:
                Draft202012Validator(
                    {**schema, "components": SPEC["components"]}, format_checker=FormatChecker()
                ).validate(data)
            if status >= 400:
                assert set(data) == {"detail"} and isinstance(data["detail"], (str, list)), (method, template, data)
        self.steps.append((method, template, actor, status, normalize(data)))
        return data

    def login(self, label, email, password=FIXTURE["password"], status=200):
        result = self.step("POST", "/api/auth/login", status, body={"email": email, "password": password})
        if status == 200:
            self.tokens[label] = result["access_token"]
            return result["user"]

    def run(self):
        step = self.step
        patient = FIXTURE["actors"]["patient"]["patientId"]
        doctor = FIXTURE["actors"]["doctor"]["id"]
        other_doctor = FIXTURE["actors"]["otherDoctor"]["id"]
        answer = FIXTURE["answerId"]
        notes = "/api/patient-memory/{patient_id}/notes"
        note = notes + "/{note_id}"
        feedback = "/api/rag/answers/{answer_id}/feedback"
        topic = "/api/forum/topics/{topic_id}"
        reply = "/api/forum/replies/{reply_id}"
        for probe in ["/health", "/ready"]:
            step("GET", probe, 200)
        step("GET", "/api/auth/me", 401)
        step("GET", "/api/auth/registration", 200)
        for label, actor in FIXTURE["actors"].items():
            user = self.login(label, actor["email"])
            assert user["id"] == actor["id"] and user["role"] == actor["role"]
            assert step("GET", "/api/auth/me", 200, actor=label) == user
        email = "parity-new@example.com"
        before = set(self.mailbox.glob("*.eml"))
        credentials = {"email": email, "password": FIXTURE["password"], "role": "patient"}
        step("POST", "/api/auth/signup", 202, body=credentials)
        verify = self.mail(before)
        self.login("new", email, status=403)
        step("POST", "/api/auth/verification/resend", 202, body={"email": email})
        step("POST", "/api/auth/verify-email", 200, body={"token": verify})
        step("POST", "/api/auth/verify-email", 400, body={"token": verify})
        self.login("new", email)
        before = set(self.mailbox.glob("*.eml"))
        step("POST", "/api/auth/password-reset/request", 202, body={"email": email})
        reset = self.mail(before)
        step("POST", "/api/auth/verify-email", 400, body={"token": reset})
        step(
            "POST",
            "/api/auth/password-reset/confirm",
            200,
            body={"token": reset, "new_password": "synthetic-reset-password"},
        )
        step("GET", "/api/auth/me", 401, actor="new")
        self.login("new", email, "synthetic-reset-password")
        before = set(self.mailbox.glob("*.eml"))
        invite_email = "parity-invited@example.com"
        step("POST", "/api/auth/invitations", 202, actor="admin", body={"email": invite_email, "role": "admin"})
        invite = self.mail(before, "invite")
        step(
            "POST",
            "/api/auth/signup",
            201,
            body={**credentials, "email": invite_email, "role": "admin", "invite_token": invite},
        )
        step("GET", "/api/dashboard/queue", 200, actor="admin")
        step("GET", "/api/dashboard/queue", 200, actor="doctor")
        step("GET", "/api/dashboard/queue", 403, actor="patient")
        step("GET", "/api/security/consents", 200, actor="patient")
        consent = {"patient_id": patient, "data_category": "Conversation history", "shared": False}
        step("PUT", "/api/security/consents", 200, actor="patient", body=consent)
        step("GET", "/api/patient-memory/{patient_id}", 404, actor="doctor", patient_id=patient)
        step("PUT", "/api/security/consents", 200, actor="patient", body={**consent, "shared": True})
        step("GET", "/api/patient-memory/patients", 200, actor="doctor")
        thread = step("GET", "/api/patient-memory/{patient_id}", 200, actor="doctor", patient_id=patient)
        assert thread["patient_id"] == patient
        step("GET", notes, 200, actor="doctor", patient_id=patient)
        step("GET", notes, 404, actor="otherDoctor", patient_id=patient)
        created = step(
            "POST",
            notes,
            201,
            actor="doctor",
            patient_id=patient,
            body={"text": "Synthetic note.", "answer_id": answer},
        )
        note_id = created["id"]
        step(
            "PUT",
            note,
            200,
            actor="doctor",
            patient_id=patient,
            note_id=note_id,
            body={"text": "Edited synthetic note."},
        )
        step("GET", "/api/patient-memory/{patient_id}/chart", 503, actor="doctor", patient_id=patient)
        step("POST", note + "/export", 503, actor="doctor", patient_id=patient, note_id=note_id, body={"confirm": True})
        step("DELETE", note, 204, actor="doctor", patient_id=patient, note_id=note_id)
        step(
            "POST",
            "/api/body-map/pain-reports",
            501,
            actor="patient",
            body={
                "patient_id": patient,
                "body_region": "Arm",
                "pain_type": "Aching",
                "severity": 4,
                "duration": "One day",
            },
        )
        question = {
            "request_id": str(uuid4()),
            "text": "What is a polygon?",
            "category": "Symptoms",
            "external_ok": True,
        }
        asked = step("POST", "/api/rag/questions", 201, actor="patient", body=question)
        assert asked["question"]["patient_id"] == patient
        assert asked["answer"]["sources"][0]["chunk_id"] == "fixture-polygon"
        step("POST", "/api/rag/questions", 409, actor="patient", body=question)
        step("POST", "/api/rag/questions", 422, actor="patient", body={**question, "unexpected": "redaction sentinel"})
        asked_by_doctor = step(
            "POST", "/api/rag/questions", 201, actor="doctor", body={**question, "text": "What is a circle?"}
        )
        assert (
            asked_by_doctor["question"]["patient_id"] is None and asked_by_doctor["question"]["status"] == "abstained"
        )
        step("GET", "/api/rag/questions", 200, actor="patient")
        step("GET", "/api/rag/questions", 200, actor="doctor")
        step("GET", feedback, 404, actor="otherPatient", answer_id=answer)
        feedback_payload = {"rating": "helpful", "accuracy_concern": True}
        step("POST", feedback, 201, actor="patient", answer_id=answer, body=feedback_payload)
        step("GET", feedback, 200, actor="patient", answer_id=answer)
        step(
            "PUT", feedback, 200, actor="patient", answer_id=answer, body={**feedback_payload, "rating": "not-helpful"}
        )
        reviews = step("GET", "/api/admin/reviews", 200, actor="admin")
        version = next(item["version"] for item in reviews["items"] if item["answer_id"] == answer)
        step(
            "PUT",
            "/api/admin/reviews/{answer_id}",
            204,
            actor="admin",
            answer_id=answer,
            body={"status": "resolved", "version": version},
        )
        step(
            "PUT",
            "/api/admin/reviews/{answer_id}",
            409,
            actor="admin",
            answer_id=answer,
            body={"status": "referred", "version": version},
        )
        step("GET", "/api/admin/analytics", 200, actor="admin")
        step("DELETE", feedback, 204, actor="patient", answer_id=answer)
        step("GET", "/api/admin/users", 200, actor="admin")
        step(
            "PATCH",
            "/api/admin/users/{user_id}/label",
            204,
            actor="admin",
            user_id=other_doctor,
            body={"display_name": "Synthetic Doctor"},
        )
        step(
            "PATCH",
            "/api/admin/users/{user_id}/status",
            204,
            actor="admin",
            user_id=other_doctor,
            body={"is_active": False},
        )
        step("POST", "/api/admin/users/{user_id}/archive", 204, actor="admin", user_id=other_doctor)
        step(
            "PUT",
            "/api/admin/patients/{patient_id}/assignment",
            204,
            actor="admin",
            patient_id=patient,
            body={"doctor_id": doctor},
        )
        step("GET", "/api/admin/settings", 200, actor="admin")
        step("PUT", "/api/admin/settings", 200, actor="admin", body={"registration_open": True, "forum_posting": True})
        step("GET", "/api/eval/status", 200, actor="admin")
        step("GET", "/api/forum/topics", 200, actor="patient", params={"q": "Parity"})
        topic_id = step(
            "POST",
            "/api/forum/topics",
            201,
            actor="patient",
            body={"category": "Evidence", "title": "Parity topic", "body": "Synthetic content."},
        )["id"]
        step("GET", topic, 200, actor="doctor", topic_id=topic_id)
        step("PATCH", topic, 404, actor="otherPatient", topic_id=topic_id, body={"title": "Denied"})
        step("PATCH", topic, 200, actor="patient", topic_id=topic_id, body={"title": "Parity topic edited"})
        reply_id = step(
            "POST", topic + "/replies", 201, actor="doctor", topic_id=topic_id, body={"body": "Synthetic reply."}
        )["id"]
        step("PATCH", reply, 200, actor="doctor", reply_id=reply_id, body={"body": "Synthetic reply edited."})
        report_id = step(
            "POST",
            topic + "/reports",
            201,
            actor="doctor",
            topic_id=topic_id,
            body={"reason": "Other", "details": "Synthetic report."},
        )["id"]
        step("GET", "/api/forum/reports", 200, actor="admin")
        step(
            "PATCH",
            "/api/forum/reports/{report_id}",
            200,
            actor="admin",
            report_id=report_id,
            body={"status": "resolved"},
        )
        step("PATCH", reply + "/moderation", 200, actor="admin", reply_id=reply_id, body={"hidden": True})
        step("PATCH", reply + "/moderation", 200, actor="admin", reply_id=reply_id, body={"hidden": False})
        step("PATCH", topic + "/moderation", 200, actor="admin", topic_id=topic_id, body={"hidden": True})
        step("GET", topic, 404, actor="patient", topic_id=topic_id)
        step("PATCH", topic + "/moderation", 200, actor="admin", topic_id=topic_id, body={"hidden": False})
        step("DELETE", reply, 204, actor="doctor", reply_id=reply_id)
        step("DELETE", topic, 204, actor="patient", topic_id=topic_id)
        step("GET", "/api/security/audit-log", 200, actor="admin")
        step("GET", "/api/security/audit-log", 403, actor="doctor")
        expected = {(method.upper(), template) for template, operations in PATHS.items() for method in operations}
        assert expected == {(method, path) for method, path, *_ in self.steps}
        return self.steps


def normalize(value):
    if isinstance(value, list):
        return [normalize(item) for item in value]
    if isinstance(value, dict):
        if "detail" in value:  # Status and safe envelope shape are checked separately.
            return {"detail": type(value["detail"]).__name__}
        return {
            key: "<synthetic>" if key in {"access_token", "hash", "prev_hash"} and item is not None else normalize(item)
            for key, item in value.items()
        }
    if isinstance(value, str) and DATE_PATTERN.fullmatch(value):
        return "<utc>"
    if isinstance(value, str) and UUID_PATTERN.fullmatch(value) and value not in KNOWN_IDS:
        UUID(value)
        return "<uuid>"
    return value


def compare_steps(legacy, migrated):
    differences = []
    for before, after in zip(legacy, migrated, strict=True):
        if before == after:
            continue
        if before[:4] == after[:4] == ("POST", "/api/rag/questions", "doctor", 201):
            # The legacy immediate body loses the stored abstention reason. PHP returns it
            # immediately as well as on the history read, which is compared independently.
            expected = {**before[4], "reason": "The local knowledge base did not contain enough relevant evidence."}
            if before[4]["reason"] is None and after[4] == expected:
                continue
        differences.append((before, after))
    for before, after in differences:
        print(before[:4], before[4], after[4])
    if differences:
        raise AssertionError(f"{len(differences)} scenario response differences across 54 operations.")
    print(f"{len(legacy)} scenario steps match across 54 legacy and PHP operations.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("legacy_url")
    parser.add_argument("legacy_mailbox", type=Path)
    parser.add_argument("php_url")
    parser.add_argument("php_mailbox", type=Path)
    args = parser.parse_args()
    legacy = Journey(args.legacy_url, args.legacy_mailbox).run()
    migrated = Journey(args.php_url, args.php_mailbox).run()
    compare_steps(legacy, migrated)


if __name__ == "__main__":
    main()
