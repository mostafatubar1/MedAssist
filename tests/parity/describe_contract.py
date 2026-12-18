"""Annotate the frozen legacy public OpenAPI with observed permissions and status envelopes."""

import json
from pathlib import Path

FILE = Path("contracts/public.openapi.json")
PUBLIC = {
    "registration",
    "signup",
    "login",
    "verify-email",
    "verification/resend",
    "password-reset/request",
    "password-reset/confirm",
}
MEMBERS = ["patient", "doctor"]
ALL = [*MEMBERS, "admin"]
ERROR_DESCRIPTION = {
    400: "Invalid or expired link or invalid request.",
    401: "A valid bearer session is required.",
    403: "Insufficient role or current policy denies this action.",
    404: "Resource is absent or unavailable in the caller's scope.",
    409: "Request conflicts with the current resource state.",
    422: "Invalid request fields or a submission safety check refused the request.",
    429: "The upstream answer provider rate-limited the submission.",
    501: "Pain report delivery is reserved and unavailable.",
    502: "Answer or FHIR response could not be verified.",
    503: "A required service is unavailable or the application is not ready.",
    504: "Submission expired or its upstream outcome was uncertain.",
}


def audit_scope(path, method):
    if path in {"/health", "/ready"}:
        return [], "P1", [503] if path == "/ready" else []
    if path.startswith("/api/auth/"):
        action = path.removeprefix("/api/auth/")
        if action in PUBLIC:
            codes = {
                "signup": [400, 403, 409, 422, 503],
                "login": [401, 403, 422],
                "verify-email": [400, 422],
                "password-reset/confirm": [400, 422],
            }
            return [], "P4", codes.get(action, [] if method == "get" else [422])
        return ("admin" if action == "invitations" else ALL), "P4", [401, 403, 409, 503] if method == "post" else [401]
    if path.startswith("/api/security/"):
        return ("admin" if path.endswith("audit-log") else "patient"), "P4", [401, 403, 404, 409]
    if path.startswith("/api/rag/answers/"):
        return MEMBERS, "L2", [401, 403, 404, 409, 422]
    if path.startswith("/api/rag/"):
        return MEMBERS, "P5", [401, 403] + ([409, 422, 429, 502, 503, 504] if method == "post" else [])
    if path.startswith("/api/body-map/"):
        return MEMBERS, "P5", [401, 403, 422, 501]
    if path.startswith("/api/patient-memory/"):
        return "doctor", "P6", [401, 403, 404, 409, 422] + ([502, 503] if "/chart" in path or "/export" in path else [])
    if path.startswith("/api/dashboard/"):
        return ["doctor", "admin"], "P6", [401, 403]
    if path.startswith("/api/admin/"):
        return "admin", "L3" if method == "get" else "P8", [401, 403, 404, 409, 422]
    if path.startswith("/api/eval/"):
        return "admin", "P8", [401, 403, 503]
    if path.startswith("/api/forum/"):
        moderation = "/forum/reports" in path or path.endswith("/moderation")
        roles = "admin" if moderation else (ALL if method == "get" else MEMBERS)
        return roles, "L1", [401, 403, 404, 422]
    raise ValueError(path)


def update_contract():
    document = json.loads(FILE.read_text())
    components = document["components"]["schemas"]
    components["SafeError"] = {
        "type": "object",
        "additionalProperties": False,
        "required": ["detail"],
        "properties": {"detail": {"type": "string"}},
        "examples": [{"detail": "Insufficient role"}, {"detail": "Not Found"}],
    }
    for path, methods in document["paths"].items():
        for method, operation in methods.items():
            roles, package, codes = audit_scope(path, method)
            operation["x-required-roles"] = [roles] if isinstance(roles, str) else roles
            operation["x-migration-package"] = package
            for status in codes:
                error_ref = {"$ref": "#/components/schemas/SafeError"}
                if status == 422:
                    error_ref = {"anyOf": [error_ref, {"$ref": "#/components/schemas/HTTPValidationError"}]}
                operation["responses"][str(status)] = {
                    "description": ERROR_DESCRIPTION[status],
                    "content": {"application/json": {"schema": error_ref}},
                }
                if status == 429:
                    operation["responses"][str(status)]["headers"] = {
                        "Retry-After": {"schema": {"type": "string", "maxLength": 80}}
                    }
    FILE.write_text(json.dumps(document, indent=2, ensure_ascii=False, sort_keys=True) + "\n")


if __name__ == "__main__":
    update_contract()
