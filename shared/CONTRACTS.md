# API contract

Pydantic models in [shared/python/schemas.py](python/schemas.py) and the
domain routers define the JSON request and response shapes. FastAPI exposes the generated contract at
`/openapi.json` and its interactive reference at `/docs`. The browser sends
and receives JSON through `frontend/api/client.js`.

UUID fields are strings in JSON. Timestamps use ISO 8601 with a UTC offset.
The authenticated account ID and patient profile ID are separate. Doctor and
administrator queue responses have separate field sets enforced at the server.
Review callers and update contract tests when changing a field or status.


Public signup returns HTTP 202 while email verification is pending. Invited
accounts complete the email check through their invite link and receive a
session after acceptance. Both doctor and patient accounts use `/api/rag/questions`.
The server derives authorship from the session. Doctor-authored questions have
a null patient ID. Feedback can include an accuracy concern alongside usefulness.

Clinical note and FHIR operations require current assignment, conversation
sharing and consultation consent. The client submits a local patient/note ID
and explicit confirmation. Chart selection comes from server configuration.
