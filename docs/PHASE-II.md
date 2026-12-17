# MedAssist Phase II

[Professor requirements](../professor.txt) · [Phase I baseline](SRS.md) · [Run instructions](../README.md)

The Phase I SRS is retained as the baseline. This supplement maps the implemented changes to the professor's eight requirements.

| Requirement | Roles and acceptance | Phase I trace |
|---|---|---|
| 1. Registration and sign-in | Patients and doctors verify by email. Administrators invite accounts of any role. A password reset consumes one link and invalidates existing tokens. Permissions resolve from the database. | FUR-02–07, NFUR-07–08 |
| 2. Administration | Administrators manage the directory, assignments, registration and posting. Question oversight shows IDs, times and status. Thirty-day aggregates show submitters, volume, answer rate and accuracy among adjudicated feedback. | FUR-34–39 |
| 3. Questions and tracking | Patients and doctors submit and track their own pending, answered, abstained and failed questions. Doctors access shared patient answers through current assignment and consent. | FUR-18–22, FUR-28–31 |
| 4. Evidence and generation | The original question retrieves local evidence. With permission and sufficient evidence, one Groq `openai/gpt-oss-120b` request can produce a cited educational answer. Invalid citations cause abstention. | FUR-17–20, NFUR-06 |
| 5. Filtering and related questions | Both roles filter saved submissions by category, status and text. Suggestions use the selected category, matching words and recent owner history, with general starters. Suggestions populate an editable draft. | FUR-18, FUR-22 |
| 6. Clinical workflow | Assigned doctors open shared answers and create, edit or delete local notes with separate patient consent. They can explicitly send a saved note to an operator-linked FHIR R4 chart. | FUR-24, FUR-28–32 |
| 7. Community | Patients and doctors search discussions, post, reply, edit, delete and report. Administrators review reports and hide or restore posts and replies. | FUR-27, FUR-33, FUR-40 |
| 8. Feedback | Authors can save usefulness and an independent accuracy concern. Administrators work from metadata, referenced source titles and a manual review outcome. The owner can use those outcomes for manual KB maintenance. | FUR-21, FUR-37, FUR-41 |

## Architecture

```mermaid
flowchart LR
    P[Patient] --> V[HTML CSS and browser modules]
    D[Doctor] --> V
    A[Administrator] --> V
    V --> C[API client]
    C --> R[FastAPI routers and Pydantic contracts]
    R --> G[Roles, ownership and consent]
    G --> S[(SQLAlchemy and SQLite)]
    G --> I[Local evidence index]
    I --> L[Groq Adapter]
    G --> F[Trusted FHIR R4 endpoint]
    R --> M[SMTP or private local outbox]
```

SQLite holds transactional application data. Alembic backfills legacy question authors from their patient profiles and adds disabled consultation consent for existing patients. The local knowledge index remains owner-managed. The Groq Adapter encapsulates generation. Doctor queue sort functions form the sorting Strategy.

```mermaid
erDiagram
    USER ||--|| USER_CREDENTIAL : authenticates
    USER o|--o{ AUTH_TOKEN : receives
    USER ||--o| PATIENT : owns
    USER o|--o{ PATIENT : assigned_doctor
    USER ||--o{ QUESTION : authors
    PATIENT o|--o{ QUESTION : contextualizes
    QUESTION ||--o| ANSWER : receives
    ANSWER ||--o| ANSWER_FEEDBACK : rated_by_author
    PATIENT ||--o{ CONSENT_SETTING : controls
    PATIENT ||--o{ CONSULTATION_NOTE : holds
    USER ||--o{ CONSULTATION_NOTE : writes
    ANSWER o|--o{ CONSULTATION_NOTE : referenced_by
    USER ||--o{ FORUM_TOPIC : publishes
    FORUM_TOPIC ||--o{ FORUM_REPLY : contains
    FORUM_TOPIC ||--o{ FORUM_REPORT : reported_in
```

Questions are unique by author and request ID. Patient consent is unique by profile and category. Feedback is keyed by answer ID. The FHIR chart ID comes from the trusted operator crosswalk.

## Question activity

```mermaid
flowchart TD
    A[Compose and approve] --> B[Validate role and question]
    B --> C[Reserve pending question]
    C --> D{Usable evidence}
    D -- No --> E[Save abstention]
    D -- Yes --> F[Request one completion]
    F --> G{Citations valid}
    G -- Yes --> H[Save answer and sources]
    G -- No --> E
    F -- Service error --> I[Record failure]
    E --> J[Show submission history]
    H --> J
    I --> J
```

## Consultation export

```mermaid
sequenceDiagram
    actor Doctor
    participant API as MedAssist API
    participant DB as SQLite
    participant FHIR as FHIR R4
    Doctor->>API: Confirm sending a saved note
    API->>DB: Check assignment, author and consent
    API->>FHIR: Read linked Patient
    API->>DB: Record attempt and lock note content
    API->>FHIR: Conditional create DocumentReference
    API->>FHIR: Read DocumentReference and match content
    API->>DB: Save confirmed document ID and audit event
    API-->>Doctor: Confirm delivery
```

The integration uses the [FHIR R4 DocumentReference resource](https://hl7.org/fhir/R4/documentreference.html) and [FHIR conditional create](https://hl7.org/fhir/R4/http.html#ccreate). The acceptance run used two synthetic charts on the [HAPI R4 test server](https://hapi.fhir.org/). The intended chart gained one document and the second chart was unchanged. Duplicate export, mismatched chart access and consent revocation were checked. Access to an institution's system depends on its FHIR write permissions.

Accuracy represents correct assessments divided by correct plus incorrect assessments. The dashboard labels the reviewed sample size. Live corpus quality and clinical performance require separate evaluation.

The administrator can also display an owner-reviewed Plain RAG summary. The
[summary format](../README.md#show-reviewed-evaluation-results) records the
evaluation date, sample size, index digest and measured outcomes. Absent
results remain unmeasured. An invalid file produces an unavailable status.
