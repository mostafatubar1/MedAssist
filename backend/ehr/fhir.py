"""FHIR R4 integration with a configured clinical endpoint and chart crosswalk."""

import base64
import json
import os
import re
from urllib.parse import urlencode, urlsplit
from uuid import UUID

import httpx
from fastapi import HTTPException

from backend.models import ConsultationNoteModel

FHIR_ID = re.compile(r"[A-Za-z0-9.-]{1,64}")
NOTE_IDENTIFIER = "urn:medassist:consultation-note"


def chart_id(patient_id: UUID) -> str | None:
    try:
        mapping = json.loads(os.getenv("FHIR_PATIENT_MAP", "{}"))
        value = mapping.get(str(patient_id)) if isinstance(mapping, dict) else None
    except ValueError:
        return None
    return value if isinstance(value, str) and FHIR_ID.fullmatch(value) else None


def configured(patient_id: UUID) -> bool:
    return bool(os.getenv("FHIR_BASE_URL") and chart_id(patient_id))


def _request(method: str, resource: str, **kwargs) -> dict:
    base = os.getenv("FHIR_BASE_URL", "").rstrip("/")
    parsed = urlsplit(base)
    token = os.getenv("FHIR_BEARER_TOKEN", "")
    if parsed.scheme != "https" and not (
        parsed.scheme == "http" and parsed.hostname in {"127.0.0.1", "localhost", "::1"} and not token
    ):
        raise HTTPException(503, "Configure a trusted HTTPS FHIR endpoint.")
    if not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise HTTPException(503, "The configured FHIR address is invalid.")
    headers = {
        "Accept": "application/fhir+json",
        "Cache-Control": "no-cache",
        **({"Authorization": f"Bearer {token}"} if token else {}),
        **kwargs.pop("headers", {}),
    }
    try:
        response = httpx.request(method, f"{base}/{resource}", headers=headers, timeout=8.0, **kwargs)
        response.raise_for_status()
        data = response.json()
        if not isinstance(data, dict):
            raise ValueError
        return data
    except (httpx.HTTPError, ValueError) as exc:
        detail = "FHIR delivery is unconfirmed. Check the chart or retry this same note." if method == "POST" else (
            "The linked FHIR chart or document could not be verified."
        )
        raise HTTPException(502, detail) from exc


def read_chart(patient_id: UUID) -> dict[str, str]:
    remote_id = chart_id(patient_id)
    if not configured(patient_id):
        raise HTTPException(503, "No FHIR chart is configured for this patient.")
    record = _request("GET", f"Patient/{remote_id}")
    if record.get("resourceType") != "Patient" or record.get("id") != remote_id or record.get("active") is False:
        raise HTTPException(502, "The FHIR endpoint returned an unexpected patient.")
    # Display the verified chart identifier. The application already has an authorized patient selector.
    return {"id": remote_id}


def export_note(note: ConsultationNoteModel, chart: str) -> str:
    subject = f"Patient/{chart}"
    attachment = base64.b64encode(note.text.encode("utf-8")).decode("ascii")
    document = {
        "resourceType": "DocumentReference",
        "status": "current",
        "identifier": [{"system": NOTE_IDENTIFIER, "value": str(note.id)}],
        "subject": {"reference": subject},
        "content": [{"attachment": {"contentType": "text/plain; charset=utf-8", "data": attachment}}],
    }
    search = urlencode({"identifier": f"{NOTE_IDENTIFIER}|{note.id}"})
    created = _request("POST", "DocumentReference", json=document, headers={
        "Content-Type": "application/fhir+json",
        "If-None-Exist": search,
        "Prefer": "return=representation",
    })
    doc_id = created.get("id")
    if not isinstance(doc_id, str) or not FHIR_ID.fullmatch(doc_id):
        raise HTTPException(502, "FHIR delivery is unconfirmed. Check the chart or retry this same note.")
    saved = _request("GET", f"DocumentReference/{doc_id}")
    if (saved.get("resourceType") != "DocumentReference" or saved.get("id") != doc_id
            or saved.get("subject", {}).get("reference", "").split("/")[-2:] != ["Patient", chart]
            or {"system": NOTE_IDENTIFIER, "value": str(note.id)} not in saved.get("identifier", [])
            or not any(content.get("attachment", {}).get("data") == attachment for content in saved.get("content", []))):
        raise HTTPException(502, "The saved FHIR document could not be verified.")
    return doc_id
