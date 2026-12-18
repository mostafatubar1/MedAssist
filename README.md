# MedAssist

MedAssist is a university Software Engineering project for role-based educational questions and controlled review. The responsive interface uses handwritten HTML, CSS and JavaScript modules. Symfony serves the public API and owns SQLite through Doctrine DBAL and Doctrine Migrations. A private Python worker handles evidence retrieval, generation and reviewed evaluation.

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
web/              Symfony public API, SQLite storage and operational commands
ai/               Private evidence retrieval, Groq Adapter and evaluation checks
frontend/         HTML/CSS/JavaScript views and browser API client
contracts/        Public OpenAPI 3.1 specification
backend/, shared/ Legacy FastAPI and Alembic rollback and parity sources
docs/, deploy/    Specifications, release procedure and host configuration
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

## Run the PHP API and private worker

Use PHP 8.5 with PDO SQLite, Curl, mbstring and Argon2id, Composer 2, Python 3.12 and Node.js. From the repository root:

```bash
composer install --working-dir=web
python3.12 -m venv .venv-ai
.venv-ai/bin/python -m pip install -r ai/requirements.txt
test -e .env || cp .env.example .env
```

Set `JWT_SECRET` and `AI_SERVICE_TOKEN` to two distinct random values of at least 32 bytes. Generate each with `openssl rand -hex 32`. Keep the existing JWT secret when adopting an existing database. Set `DATABASE_URL` to the selected SQLite path, for example `sqlite:////absolute/path/medassist.db`. The launcher loads root `.env` with process overrides and passes each runtime its own settings.

For a **new** SQLite file, run the fresh command once. Use the [adoption procedure](docs/PHP-MIGRATION-RELEASE.md) for a legacy file.

```bash
.venv-ai/bin/python deploy/medassist console medassist:database fresh
.venv-ai/bin/python deploy/medassist php
```

Check the PHP service with `curl -fsS http://localhost:8000/ready`. Start the worker in another terminal:

```bash
.venv-ai/bin/python deploy/medassist ai
```

Open the Vite frontend on port 5173. The API contract is available from `/openapi.json`. Login and saved history work during worker downtime. For a production host, use [PHP-FPM and Apache](deploy/README.md).

### Accounts and consultation notes

Create an administrator from the local terminal. The command prompts for a password.

```bash
.venv-ai/bin/python deploy/medassist console medassist:admin:create admin@example.com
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

### Adopt an existing SQLite database

Follow the [backup, candidate preparation and cutover procedure](docs/PHP-MIGRATION-RELEASE.md). A fresh database and a legacy adoption are separate operations. Keep the original path, secret bytes and verified backup for rollback.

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
.venv-ai/bin/python deploy/medassist index build
.venv-ai/bin/python deploy/medassist index inspect
```

The build uses the cached encoder and writes `RAG_INDEX_PATH` atomically.
Inspect reads one question from standard input and shows local scores and
excerpts. Use the owner's calibration examples to choose `RAG_MIN_SCORE`.
Set `GROQ_API_KEY` in the private worker environment when approved educational questions
may be sent to Groq. Restart the worker after rebuilding the index or changing
its settings. Missing evidence or a missing cutoff causes an abstention.
One explicitly approved, supported question can use one completion with
`openai/gpt-oss-120b`. The browser displays verified source excerpts and marks
live answers unscored.

## Show reviewed evaluation results

Place a manually reviewed aggregate summary at `backend/eval/results/summary.json`.
Provide `date` in ISO format, a public or synthetic case-set identifier as `sample_id`,
`index_digest` as the SHA-256 of the configured NPZ archive, and `n` as the number of
cases in the sample. For accuracy, include `accuracy_reviewed` and `accuracy_correct`
and set `accuracy` to their ratio. Include measured `faithfulness` and `retrieval_quality`
as fractions from 0 to 1 and `latency_ms` in milliseconds. Omit unmeasured fields or
set them to `null`. The evaluation page shows the operator-supplied results after checking
the index match. See the [feedback workflow](docs/AUDIT-IMPLEMENTATION.md#feedback-follow-through)
for guidance on case provenance and privacy.

## Validation

Frontend:

```bash
cd frontend
npm run lint
node --test
npm run build
VITE_ENABLE_DEMO_DATA=true npm run build
```

PHP and private AI:

```bash
composer validate --strict --working-dir=web
(cd web && vendor/bin/phpunit)
.venv-ai/bin/python -m pip install -r ai/requirements-dev.txt
.venv-ai/bin/python -m pytest -q ai/tests
```

## Integration rules

1. [Public OpenAPI](contracts/public.openapi.json) defines the browser contract. Pydantic defines the separate private worker contract.
2. `frontend/api/client.js` handles browser requests and response errors.
3. Resolve patient profiles through `patients.user_id`. Use the separate profile ID for patient records.
4. Enable fictional demo data with `VITE_ENABLE_DEMO_DATA=true`. Show real failures in the live workspace.

## Current routes

- Public: `/`, `/login`, `/signup`, `/forgot-password`, `/verify-email`
- Patient: `/patient/chat`, `/patient/body-map`, `/patient/consent`, `/patient/forum`
- Doctor: `/doctor/dashboard`, `/doctor/questions`, `/doctor/chat`, `/doctor/forum`
- Administrator: `/admin/dashboard`, `/admin/security`, `/admin/forum`, `/admin/evaluation`

Administrator accounts require controlled provisioning. Evaluation is an administrator navigation item in Phase 1, not a doctor-facing workflow.
