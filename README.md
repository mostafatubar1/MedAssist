# MedAssist

MedAssist is a university Software Engineering project for role-based educational questions and controlled review. The responsive interface uses handwritten HTML, CSS and JavaScript modules. A FastAPI application serves the API, SQLAlchemy maps records to SQLite, and Alembic manages the database schema.

Use fictional, non-identifying input. MedAssist provides educational information and links to source excerpts. Contact local emergency services for emergencies.

## Team ownership

| Owner | Branch | Domain |
|---|---|---|
| Mostafa Wael | `feature/rag-core` | Team leadership, evidence retrieval, answer generation, citations, and integration |
| Ziyad Mohamed | `feature/security-consent` | Authentication, consent, audit, security, and account trust |
| Adham Ahmed | `feature/body-map` | Interactive body map, pain reports, and question-context adapter |
| Omar Yassen | `feature/patient-memory` | Conversation memory, doctor patient threads, and clinical-workflow handoff |
| Noureldin Ahmed | `feature/swe-lead` | Dashboards, administration, forum, evaluation, and quality coordination |

See the [Phase I specification](docs/SRS.md) and the [Phase II implementation](docs/PHASE-II.md).

## Repository structure

```text
backend/          FastAPI controllers, SQLAlchemy models and evidence retrieval
frontend/         HTML/CSS/JavaScript views and browser API client
shared/           Pydantic request and response schemas
docs/             Master SRS, prototype figures, and internal team handoffs
deploy/           Container and nginx configuration
professor.txt     Project requirements
```

## Run the frontend

```bash
cd frontend
npm ci
npm run dev
```

Open `http://localhost:5173`.

To use the fictional prototype records and role shortcuts:

```bash
cd frontend
VITE_ENABLE_DEMO_DATA=true npm run dev
```

Demo mode is visibly labelled. Live requests show their actual failures. Set
`VITE_API_BASE_URL` in the invoking shell or `frontend/.env.local` when the
API runs on another origin.

## Run the backend

Use Python 3.12. If your Python installation is managed by uv, use
`uv venv --seed --python 3.12 .venv` in place of the first command.

```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements-dev.txt
test -e .env || cp .env.example .env
python -c 'import secrets; print(secrets.token_urlsafe(32))'
```

Put the generated secret in `JWT_SECRET` in `.env`. From the repository root,
apply the migrations and start the API. The API, Alembic, and account CLI load
`.env` automatically. Exported variables take precedence.

```bash
alembic -c backend/alembic.ini upgrade head
uvicorn backend.main:app --no-access-log
```

The API is available at `http://localhost:8000` and Swagger at `http://localhost:8000/docs`.
Check the database and migration revision with `curl -fsS http://localhost:8000/ready`.
Vite uses port 5173 by default. If you select another port, add its exact origin
to `CORS_ORIGINS` and update `AUTH_PUBLIC_ORIGIN`.
Keep one API worker for the local database and in-process request limits.

### Windows PowerShell

Use Python 3.12.4 or later in the 3.12 series so newly created local mailboxes have restricted Windows permissions. Run these commands from the repository root.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements-dev.txt
if (!(Test-Path -LiteralPath .env)) { Copy-Item -LiteralPath .env.example -Destination .env }
.\.venv\Scripts\python.exe -c 'import secrets; print(secrets.token_urlsafe(32))'
```

Set `JWT_SECRET` in `.env` to the generated value, then apply the migrations and start the API.

```powershell
.\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini upgrade head
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --no-access-log
```

Run `npm ci` and `npm run dev` inside `frontend` from a second PowerShell window. Open `http://localhost:5173`. The API readiness check is `Invoke-RestMethod http://localhost:8000/ready`.

### Accounts and consultation notes

Create an administrator from the local terminal. The command prompts for a password.

```bash
python -m backend.auth.setup create-admin admin@example.com
```

Open **Users** in the admin dashboard to invite another administrator, doctor
or patient. Public patient and doctor signups require email verification.
Existing migrated accounts retain access. To try signup or reset locally, open
the newest matching `.eml` in `var/auth-mailbox` and follow its one-time link.
If you set `AUTH_MAILBOX_DIR`, use a directory restricted to the account running MedAssist.
Use `AUTH_EMAIL_MODE=smtp` with the `AUTH_SMTP_*` settings in
[`.env.example`](.env.example) for actual email delivery.

In **Users**, assign the patient's doctor. A patient opts into **Conversation
history** to share questions submitted after assignment, and **Consultation
notes** to allow the assigned doctor to save notes. The doctor opens **Patient
threads → Patient record** for the note form.

### Connect an existing FHIR R4 chart

Configure `FHIR_BASE_URL` for the trusted server and `FHIR_BEARER_TOKEN` if it
requires a server credential. The endpoint must support reading `Patient`,
reading `DocumentReference`, and conditional creation of `DocumentReference`
by identifier. The operator maps each MedAssist **patient profile ID** to its
verified FHIR patient ID using `FHIR_PATIENT_MAP`, for example

```dotenv
FHIR_PATIENT_MAP='{"LOCAL-PATIENT-PROFILE-UUID":"FHIR-PATIENT-ID"}'
```

The clinician can verify the linked chart and explicitly send a saved note.
Only the note text is exported. Delivery is confirmed after reading back the
document and matching the chart, note identifier and text. A repeated export
uses the same identifier. See [Phase II implementation](docs/PHASE-II.md) for
the verified workflow and requirements.

### Upgrade an existing database

Stop the app and make a verified SQLite backup before upgrading the database
identified by `DATABASE_URL`. A versioned database can run the same Alembic
upgrade command. For an old SQLite database created without Alembic, run the
read-only schema check against the backup first. If it succeeds, run it again
against the database selected for upgrade, then stamp and upgrade that database.

```bash
python -m backend.alembic.verify_legacy
alembic -c backend/alembic.ini stamp 0001_initial
alembic -c backend/alembic.ini upgrade head
```

If a schema or conflicting consent check fails, resolve it on a disposable copy
before retrying. Use the verified backup for rollback.

## Prepare a local evidence index

The knowledge-base owner supplies the text files and chooses the retrieval
cutoff. An owner-supplied index and matching encoder cache can be placed at
`kb/index.npz` and `.model-cache/`. Set the approved `RAG_MIN_SCORE` in `.env`
to enable retrieval from the supplied index.

The bundled sources are MedlinePlus health-topic summaries and DailyMed drug
label material. Each source file records its title and original URL. The bundle
also includes the candidate cutoff and retrieval review in `rag_review/`.

To prepare the pinned CPU encoder for a fresh index, run this once from the repository
root with the project environment loaded.

```bash
python - <<'PY'
import os
from huggingface_hub import snapshot_download

snapshot_download(
    repo_id="Qdrant/bge-small-en-v1.5-onnx-Q",
    revision="aa8f8b060edb00e03bfdd08813a2949946c8ba55",
    cache_dir=os.getenv("RAG_MODEL_CACHE", ".model-cache"),
    allow_patterns=[
        "model_optimized.onnx", "tokenizer.json", "tokenizer_config.json",
        "config.json", "special_tokens_map.json",
    ],
    token=False,
)
PY
```

Use one UTF-8 `.txt` file per source under `RAG_DOCUMENTS_DIR` (default
`kb/documents`). Give each file a stable name. Put the title on line one,
the absolute HTTP(S) source URL on line two, a blank line, and one or more
standalone paragraphs separated by blank lines. Use public reference material
free of personal information. The URL is stored as attribution.

```bash
python -m backend.rag_core.index build
python -m backend.rag_core.index inspect
```

The build uses the cached encoder and writes `RAG_INDEX_PATH` atomically.
Inspect reads one question from standard input and shows local scores and
excerpts. Use the owner's calibration examples to choose `RAG_MIN_SCORE`.
Set `GROQ_API_KEY` in the API environment when approved educational questions
may be sent to Groq. Restart the API after rebuilding the index or changing
its settings. Missing evidence or a missing cutoff causes an abstention.
One explicitly approved, supported question can use one completion with
`openai/gpt-oss-120b`. The browser displays verified source excerpts and marks
live answers unscored.

## Show reviewed evaluation results

Place a manually reviewed aggregate summary at `backend/eval/results/summary.json`.
Provide `date` in ISO date format, `index_digest` as 64 lowercase hexadecimal digits,
and `n` as the positive sample size. Include measured `accuracy`, `faithfulness`,
and `retrieval_quality` as fractions from 0 to 1, and `latency_ms` in milliseconds.
Omit unmeasured fields or set them to `null`. The admin evaluation page reads
the summary when opened and displays results for Plain RAG.

## Validation

Frontend:

```bash
cd frontend
npm run lint
node --test
npm run build
VITE_ENABLE_DEMO_DATA=true npm run build
```

Backend and shared contracts:

```bash
ruff check backend shared/python
pytest -q backend/tests
```

## Integration rules

1. Pydantic schemas in `shared/python/schemas.py` generate the runtime OpenAPI contract.
2. `frontend/api/client.js` handles browser requests and response errors.
3. Resolve patient profiles through `patients.user_id`. Use the separate profile ID for patient records.
4. Enable fictional demo data with `VITE_ENABLE_DEMO_DATA=true`. Show real failures in the live workspace.

## Current routes

- Public: `/`, `/login`, `/signup`, `/forgot-password`, `/verify-email`
- Patient: `/patient/chat`, `/patient/body-map`, `/patient/consent`, `/patient/forum`
- Doctor: `/doctor/dashboard`, `/doctor/questions`, `/doctor/chat`, `/doctor/forum`
- Administrator: `/admin/dashboard`, `/admin/security`, `/admin/forum`, `/admin/evaluation`

Administrator accounts require controlled provisioning. Evaluation is an administrator navigation item in Phase 1, not a doctor-facing workflow.
