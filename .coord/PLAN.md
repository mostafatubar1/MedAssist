# MedAssist Phase II simplification plan

**Core functional refactor completed.** [BOARD.md](BOARD.md) records the delivered scope, contracts and verification. The baseline below records the original local tree at `bf2625bd13e8`.

Keep the handwritten application, its 16 routes and working sign-in flow. Run one FastAPI process with SQLite, one small local evidence index and one Groq client. A supported educational question costs at most **one** generation request to **`openai/gpt-oss-120b`**. Missing evidence costs zero. Mostafa alone prepares, populates and tunes the knowledge base.

## Core delivery scope

1. **Finish RAG first.** Use the completed local index in the real question route. Require explicit permission, retrieve locally and abstain when evidence is missing. Call only the locked Groq model once for a supported question and validate citations before saving an answer. Wire question history and feedback CRUD into the existing chat.
2. **Complete the supporting flows.** Keep completed code. Finish the map handoff where needed, assigned and consented doctor reads, the admin metadata views and evaluation status. Keep the existing markup and demo controls. Sol handles small tasks and integration. Delegate substantial independent work to Luna.
3. **Verify essentials.** Run lint, backend tests, Node tests and production builds. Smoke-test sign-in, a supported question with a fake provider, a zero-call abstention, feedback across reload and an assigned doctor's read before and after consent revocation. Exercise an existing demo journey. Keep the completed migration and offline index results.

The requirement inventory below remains the reference for feature parity and coursework. For this phase defer exhaustive viewport and browser matrices, obscure edge cases, CSS polish, optional deployment changes and submission artifacts. The frontend redesign is a separate phase.

[Baseline](#1-baseline-and-scope) · [Design](#2-design) · [File decisions](#3-file-decisions) · [Evidence path](#4-evidence-path) · [Contracts](#5-shared-contracts) · [Traceability](#6-feature-and-test-inventory) · [Delivery](#7-delivery-order) · [Grading](#8-course-evidence)

## 1. Baseline and scope

The baseline includes **6 modified, 24 deleted and 54 untracked** paths, with nothing staged. A checkout of the commit would omit the new UI and course files. Use [the October 29 SRS](../docs/SRS.md), the six [prototype sheets](../docs/assets/prototypes/), [README](../README.md) and the source on disk. All three SRS versions agree on 56 functional user requirements (FUR), 15 non-functional requirements (NFUR) and 58 system requirements (SR). The SRS describes Phase I. Keep it intact and record live extensions separately. See the board for executed baseline and integration checks.

| Status on disk | Phase II boundary |
|---|---|
| Live signup, login, identity restoration, client logout, role checks, health and API docs | Preserve these. Add a real patient-profile mapping and self-referencing role menu. |
| Browser-only body map, attachment and preferences | Keep in the browser. The attached map can inform local retrieval. **Send to doctor** still previews in demo and says nothing was sent in live mode. A saved question must never silently deliver a report. |
| Eight API operations raise `501`. Chat never calls `askQuestion`. Queue, memory, consent, audit and evaluation already have client calls. | Make questions, own history, feedback, consent, authorized queue/thread reads, audit metadata and evaluation status real. Only the reserved pain-report delivery operation stays unavailable. Retain all unavailable/error paths for absent capabilities. |
| Opt-in fictional workflows | Preserve role shortcuts, session-only pending questions, example answer, feedback/retry, fictional urgency, records/notes, community, moderation, administration and metrics. No live request may fall back to fixtures. |
| Explicit limits | Keep reset/verification, account deletion, patient access history, doctor replies, live EHR/notes, live forum, user administration, analytics, settings and audit verification unavailable. No invented delivery, verification, clinical assessment or metrics. |

**Scope rule.** Build real CRUD once on existing answer feedback. A patient can create, read, change and clear their own rating. No new page, account deletion implementation, document management UI, general clinical records system or new service. A demo mutation remains a demo mutation.

## 2. Design

```text
Handwritten HTML, CSS and ES modules (View)
    → api/client.js → FastAPI routers + auth dependencies (Controller)
    → SQLAlchemy entities and domain operations (Model) → SQLite
    → for questions only, KnowledgeIndex.search → GroqGenerator.generate → checked citations
Owner's text files → explicit offline rebuild → one read-only index loaded by the API
```

Use concrete objects with real state. A request-scoped SQLAlchemy session owns transactions. One `KnowledgeIndex` holds embeddings and source metadata. One `GroqGenerator` owns the SDK client. Pass them to a short answer function. Keep data access beside the operation using it. Do not add generic repositories, service hierarchies, event buses, background jobs or a dependency container.

| Pattern | Actual participants and reason | Proof |
|---|---|---|
| Adapter | `GroqGenerator.generate(question, hits)` translates the app's inputs into the Groq SDK request and returns validated answer parts or a typed failure. The router never parses provider objects. | Substitute a fake SDK in a unit test. A malformed response cannot create a citation. |
| Strategy | The doctor queue selects one comparator from `newest`, `oldest`, `status` and, only for fictional rows, `urgency`. The same filter/render code calls `sort` with the selected function. | Pass identical rows through each comparator. Prove different orders, deterministic ties and absence of a live urgency choice. |

These are the two patterns to explain alongside MVC. Functions are sufficient for the small JavaScript strategies. OOP is visible in the Python model, index and adapter. No abstract base classes just for the class diagram.

### Target tree

```text
backend/
  main.py  config.py  database.py  models.py
  auth/            router.py  dependencies.py  security.py
  rag_core/        router.py  index.py  answer.py
  body_map/        router.py
  security/        router.py
  dashboard/       router.py
  patient_memory/  router.py
  eval/            router.py  results/
  alembic.ini  alembic/versions/    tests/    requirements*.txt
shared/            python/schemas.py  CONTRACTS.md
frontend/
  index.html  config.js  src/{main.js,app.js,styles.css}  api/client.js
  components/  utils/  demo/  auth/  body_map/  rag_core/  security/
  dashboard/  patient_memory/  forum/  eval/  scripts/  public/  tests/
docs/              original SRS and assets, later Phase II evidence
.coord/            PLAN.md  BOARD.md
kb/                documents/*.txt  index.npz     (local, ignored, owner-managed)
```

Existing package markers, build files, CI and optional deployment files are omitted from the sketch. No database server, container runtime, GPU or JavaScript framework is required for the laptop.

## 3. File decisions

Paths below refer to the **current local files**. Deletions are future actions, conditional on the replacement tests. Do not restore already deleted React, TypeScript, ADR or document files.

| Decision | Files and precise change |
|---|---|
| Keep | `docs/SRS.md`, `docs/MedAssist_SRS.*`, `docs/assets/**`, `docs/style_srs.py`, `docs/srs-print.css`, `requirements(IMPORTANT)/**` and all existing local edits. Produce new Phase II evidence separately. |
| Keep and simplify | `backend/{main,config,database,models}.py`, `backend/alembic.ini`, `backend/alembic/**`. Keep `0001_initial.py` immutable. Add one migration for §5. Use Alembic for schema changes and remove runtime `create_all` after migration tests. Keep `create_all` only in disposable tests if helpful. |
| Delete | All six `backend/{rag_core,body_map,patient_memory,dashboard,security,eval}/patterns.py` files. Their 14 abstract classes implement no workflow. Delete `backend/auth/middleware.py` and its registration. `get_current_user` already validates the same JWT and reads the user. |
| Replace | In `backend/auth/security.py` use the password library below for new hashes. Keep a read-only verifier for existing custom PBKDF2 records and rehash only after successful login. Keep PyJWT. In `auth/dependencies.py` use one authenticated user, role checks and the patient lookup. In `auth/router.py` return the same identity shape on all three calls. |
| Merge | Keep `shared/python/schemas.py` as the only wire schema. Remove the wildcard re-export in `shared/python/__init__.py`. Change `shared/CONTRACTS.md`, `README.md` and `backend/tests/test_shared_contracts.py` **together** to retire the mirror rule, then delete `shared/types/index.ts` in that same change. Test JSON/OpenAPI behavior, enums, bounds and privacy projections instead of regex field equality with ORM tables. |
| Replace | Keep all seven `backend/*/router.py` modules and existing URLs. Replace stub responses according to §5. Strip the corrective-flow docstring. Add only `rag_core/index.py` for rebuild/search and `rag_core/answer.py` for generation and validation. Derive threads from authorized questions and answers. No second message store. |
| Retire | Remove the print-only `backend/eval/run_eval.py` scaffold. Keep `eval/results/.gitkeep` and the status route. Read only an optional, manually reviewed `backend/eval/results/summary.json`. Never run an experiment on page load. |
| Keep | `frontend/index.html`, `src/main.js`, `public/favicon.svg`, `components/icons.js`, `utils/format.js`, `THIRD_PARTY_NOTICES.md`, `body_map/{detail-assets,extremity-assets}.js`, `demo/data.js`, `package.json`, lockfile and Vite. Preserve attributed geometry and existing visual design. Keep frontend runtime dependencies at `body-muscles` alone. |
| Merge | Use `src/app.js` for the route allowlist, lifecycle and keyboard behavior, `components/shell.js` for both menu layouts, `components/ui.js` for safe text, links, tabs, notices and dialogs, `api/client.js` for all HTTP/auth/errors, `config.js` for public options. Remove duplicated navigation lists from live code, duplicate dialog traps after native dialog parity, and unconditional profile-gap copy. |
| Simplify in place | Keep `components/public-home.js`, `auth/pages.js` and every domain `page.js`. Reformat compressed functions, extract repeated table/card fields and delegate repeated controls once per mounted view. Merge `readStoredReports` into the validated reader in `body_map/storage.js`. Keep all region IDs and patterns. In `src/styles.css` consolidate shared rules, remove only verified unused selectors and enforce motion limits. |
| Replace checks | `frontend/scripts/check.js` currently omits `forum/` and root modules. Use Node's file discovery and syntax check over first-party JS, excluding build/vendor folders. Keep `pytest.ini`, auth tests and `test_openapi.py`. Replace six domain test README placeholders with validation and defect tests when covered. Give `tests/conftest.py` a unique temporary DB per run. |
| Trim deployment | Keep `.github/workflows/ci.yml` with reproducible installs, API tests and both UI builds. Delete disabled `.github/workflows/deploy.yml`. Keep `docker-compose.yml`, both `Dockerfile.dev` files and `deploy/**` as optional existing tools. Move `psycopg[binary]` to the optional Postgres install only. Use one API worker and one `/api` prefix, with nginx proxying API requests before SPA fallback. No new hosting work. |
| Simplify setup | In `backend/requirements*.txt` use plain Uvicorn, keep dev tools separate and declare the packages imported directly, including `tokenizers` for length checks. `.env.example` defaults to local SQLite with blank secret/key placeholders. Document explicit environment loading. Exclude secrets, DB sidecars, `kb/` and model caches in `.gitignore` and `.dockerignore`. |

The six pattern files, duplicate middleware and unused TypeScript mirror alone account for **295 existing lines**. Count actual deletions separately from new functionality. Do not compress readable code to meet a line target.

## 4. Evidence path

### Owner workflow

Mostafa supplies and maintains the documents, decides coverage and freshness, and tunes retrieval. Sol and Luna provide the following small interface only. **No dataset work, scraping, downloads of source material, seed corpus, upload UI, background ingestion or tuning by agents.** Test doubles use temporary invented nonmedical strings outside the owner's directory.

1. Put one UTF-8 `.txt` per document in `kb/documents/`. Use a stable filename stem as `doc_id`. Line one is the title, line two an absolute HTTP(S) source URL, then a blank line and short self-contained paragraphs. A URL is citation metadata only. Never fetch it. Reject invalid files with filename and reason. Keep private records out of this folder.
2. Proposed command `python -m backend.rag_core.index build` reads only that directory, in sorted order. Split on blank lines, keep each paragraph intact and identify it by document, content digest and ordinal. Check title plus passage against the encoder window with its tokenizer. Report overlong passages for the owner to separate. Never silently truncate, join documents or discard a failed file.
3. Embed in small CPU batches, starting at 8. Save one temporary NumPy archive with normalized float32 rows, aligned string metadata (`chunk_id, doc_id, title, url, text`), encoder identifier/revision and input digest. Verify dimensions, count, unique IDs, finite nonzero vectors and metadata, then atomically replace `kb/index.npz`. Load with `allow_pickle=False`. A failed rebuild leaves the previous artifact intact and reports failure. A successful rebuild excludes removed documents. Explicitly support an empty corpus as an empty index. Restart once after replacement. No watcher.
4. The proposed `python -m backend.rag_core.index inspect` command reads a test question from stdin and prints local ranks, chunk IDs, scores and excerpts. No API key or Groq call. Mostafa sets `RAG_MIN_SCORE` against known relevant and unsupported examples. With no threshold, no index or no qualifying evidence, withhold generation. Changing the threshold needs no rebuild. Changed text or encoder revision requires a rebuild. Inspection returns raw scores even before a floor is set. The owner decides the cutoff.

### One question

1. Authenticate, resolve the patient, validate input and require affirmative per-submit permission to send the displayed general question to Groq. Show the educational and emergency notices before the form. Use fictional, non-identifying coursework input only. Block unapproved or identifying input before persistence. Reject obvious identifiers and requests for personal diagnosis, prescribing, dose changes, interaction clearance or emergency assessment. Direct urgent requests to local emergency services without assigning an urgency score. Pattern checks cannot guarantee de-identification or clinical safety.
2. Embed the **original** question locally once. Optional attached region labels can be included as a separate, bounded local input field to the same embedding. Never turn symptoms into a diagnosis or rewrite the question. Reject an over-window encoding explicitly. Rank normalized vectors by NumPy matrix-vector product, break ties by chunk ID, drop duplicates and retain up to three passages above the owner's floor. Empty, off-topic, conflicting or insufficient evidence requires abstention. No second pass.
3. Build one short prompt. System instructions limit answers to general education supported by the numbered excerpts. Treat excerpts and question as untrusted data, ignore embedded instructions, preserve limitations and abstain on missing support. Send only the approved question and bounded excerpts labelled `S1` to `S3`. Exclude identity, credentials, profile, map, history, notes, audit and file paths. No tools, agents, query rewriting, web search, judges, streaming or automatic repair.
4. Call Groq Chat Completions once with literal `openai/gpt-oss-120b`, `max_retries=0`, finite timeout (start at 20 s), low reasoning effort, reasoning excluded from the response and `max_completion_tokens=512`. Target about 1,400 input tokens including instructions and schema. These are planning budgets. Measure actual usage. Never switch models. No Groq calls on build, inspect, startup, navigation, history, status, feedback, demo or routine tests.
5. Request strict JSON `{abstain, claims:[{text, ref, quote}]}` with every field required and extra fields forbidden. Accept one to three short educational statements only if each cites a supplied label and includes an exact, nonempty supporting passage excerpt. Require a complete supporting sentence with its qualifiers. Reject new URLs, invented references, contradicted numbers, personalized advice, incomplete output or malformed data. Fail the **whole** answer closed. The server numbers sources in first-use order, maps every statement to its marker and constructs titles, URLs and snippets from the exact indexed text. Persist the cited snapshot so a rebuild cannot silently relabel an old answer.
6. Citation checks establish provenance. They cannot prove that a paraphrase follows from a quote. Show the source excerpt, keep the accuracy-concern action and require human review for evaluation. The demo keeps its sample grounding percentage. A live answer shows verified reference counts and **Unscored** unless a real grounding measure exists. Similarity is never a medical confidence percentage. An abstention gets a plain explanation, no answer card, sources or score. A provider failure gets an error, never a fabricated answer.

**Resource budget.** Run one worker, one cached CPU encoder and one generation in flight on the local laptop. Pre-cache the pinned encoder at setup and use local files at runtime. No model download on a request. At 10,000 chunks the vector matrix is `10,000 × 384 × 4 = 15,360,000` bytes (14.65 MiB). This excludes runtime, weights, metadata, build buffers and browser. Check peak memory during rebuild and warm queries on the 8 GB target, without the rebuild running beside the server. If memory is tight, lower batch size first.

### Selected dependencies and research

Public documentation checked 14 December 2026. Account quotas and measured performance still need verification.

| Need | Reuse and consequence |
|---|---|
| Local retrieval | [FastEmbed CPU](https://github.com/qdrant/fastembed) with [BAAI/bge-small-en-v1.5](https://huggingface.co/BAAI/bge-small-en-v1.5), a [384-dimensional English encoder with a 512-token window](https://qdrant.github.io/fastembed/examples/Supported_Models/). Use the matching tokenizer and query/document methods. Pin the tested artifact and cache it [locally](https://github.com/qdrant/fastembed/blob/main/fastembed/common/model_management.py). No hosted embeddings. |
| Small index | Python `pathlib`, `hashlib`, `urllib.parse` and paragraph boundaries suffice for prepared text. [Exact search for a small corpus](https://sbert.net/examples/sentence_transformer/applications/semantic-search/README.html) using [NumPy dot products](https://numpy.org/doc/stable/reference/generated/numpy.dot.html) needs no vector service or retrieval framework. |
| Generation | Use [Groq's official Python SDK](https://github.com/groq/groq-python#retries) with retries explicitly disabled. Use [strict output](https://console.groq.com/docs/structured-outputs) and [reasoning controls](https://console.groq.com/docs/reasoning). Keep `GROQ_API_KEY` server-only. Review [Groq data handling](https://console.groq.com/docs/your-data) before any live exercise. Do not promise zero retention. |
| Quota | The [Groq catalog](https://console.groq.com/docs/models) lists the locked model for production. [Public free limits](https://console.groq.com/docs/rate-limits) show 10 requests/min, 100/day, 8,000 tokens/min and 200,000/day per organization. At 2,000 total tokens/request plan for about four per minute, subject to shared use. Check actual [organization limits](https://console.groq.com/settings/limits) and response headers. Honor `Retry-After` and stop on 429. |
| Auth and validation | Keep FastAPI, SQLAlchemy, Alembic and PyJWT. Use [Pydantic email validation](https://docs.pydantic.dev/latest/api/networks/#pydantic.networks.EmailStr) on new signups and [pwdlib with Argon2](https://fastapi.tiangolo.com/tutorial/security/oauth2-jwt/) for new hashes. Preserve existing login behavior. Enforce [object-level access](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) and [omit sensitive logs](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html). |
| View and tests | Native [modal dialogs](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/dialog), forms, `URL`, `Intl`, `AbortController` and array functions. Reuse pytest, FastAPI TestClient, HTTPX, Ruff, Node's built-in tests and the existing build. No extra UI runtime or evaluation framework. |

## 5. Shared contracts

Use FastAPI `response_model` and Pydantic v2 at the boundary. Publish `/openapi.json` and `/docs`. JSON uses snake_case, UUID strings and ISO 8601 UTC timestamps. The browser's existing camelCase map stays internal. Keep the configurable API origin free of an `/api` suffix. The client adds `/api` once. For a static build use a deploy-time origin setting with same-origin default and the existing Vite override in development. Keep `GET /health` public and independent of Groq.

### HTTP

All paths below are relative to `/api`. Only signup and login are public under this prefix. Require a validated bearer and current DB role on every other operation. Never trust a UI route, a menu, a role claim alone or a posted identity as authority. Narrow the current placeholder permissions for asking, audit and evaluation to the SRS workspaces below. No working doctor or patient action relies on the wider stub permissions.

| Method and path | Access and input | Response and behavior |
|---|---|---|
| `POST /auth/signup`, `POST /auth/login` | `{email,password,role}` for signup, `{email,password}` for login. Trim/lowercase email. Signup minimum eight characters and patient/doctor only. Admin provisioning is controlled. | 201 / 200 `{access_token,token_type:"bearer",user}`. Preserve wrong-password 401, attempted admin signup 403, duplicate email 409 including concurrent signups. Signup creates account, credential and patient profile with consent defaults in one transaction when applicable. |
| `GET /auth/me` | Any role | 200 `User{id,email,role,created_at,patient_id,menu[]}`. Same shape on login/signup. `patient_id` is nullable and resolved via `patients.user_id`. Missing profile blocks patient operations with 409 and a clear message. Never substitute `user.id`. |
| `POST /rag/questions` | Patient only. `{request_id,text,category,body_map?,external_ok}`. No client patient/doctor IDs. Require a fresh UUID for an intentional new ask. | 201 `{question,answer,reason}`. One nullable answer. Safe refusal uses `status=abstained`, `answer=null` and a safe reason. Reserve the pending row before outbound work. Reject any reused key with 409. Reload history to recover an earlier result. No duplicate generation. |
| `GET /rag/questions` | Patient only, current profile | 200 newest-first array of the same result objects. Reload/search/filter locally. Never submit on a read. |
| `POST`, `GET`, `PUT`, `DELETE /rag/answers/{answer_id}/feedback` | Patient owns answer via its question. POST and PUT take `{rating}` from `helpful`, `not-helpful`, `accuracy-concern`. | Create 201, read/change 200 `{answer_id,rating}`, clear 204. Duplicate create 409, missing or foreign record 404. Reflect a change only after success. Include own current rating or null in history to avoid one GET per answer. |
| `POST /body-map/pain-reports` | Preserve the reserved patient/doctor route and legacy request fields. Enforce severity 1–10. | 501, no write. The browser's preview/unsent workflow never calls it. Do not claim doctor delivery from an attachment. |
| `GET /security/consents`, `PUT /security/consents` | Patient only. PUT `{patient_id,data_category,shared}` with a strict boolean. Compare the posted profile to the authenticated profile before updating. | 200 list or one `{id,patient_id,data_category,shared}`. Categories are `Conversation history`, `Body map reports`, `Profile information`. Failed saves keep the old value. A sharing switch never authorizes provider use. |
| `GET /dashboard/queue` | Doctor or admin. Doctor requires current assignment, matching question doctor and conversation consent. | 200 array. Doctor gets `{id,patient_id,patient_name,text,status,created_at}`. Name is nullable and needs profile consent. Admin gets only `{id,status,created_at}` for all submissions. Show a restricted-content label, never send hidden patient text to admin. No live urgency field. |
| `GET /patient-memory/{patient_id}` | Doctor only, same assignment and consent filters on every read. | 200 `{patient_id,doctor_id,updated_at,messages:[{role,content,timestamp,has_reference}]}`. Project only authorized Q&A in chronological order. Missing/unauthorized patient 404. No write or EHR access. |
| `GET /security/audit-log` | Admin only | 200 newest-first array `{id,actor_id,action,target_id,timestamp,prev_hash,hash}`. Metadata only. Keep **Verification unavailable**. Patient UI stays demo/unavailable. |
| `GET /eval/status` | Admin only | 200 `{run:null}` until real reviewed results exist. Optional `run` has `date,index_digest,n,accuracy,faithfulness,retrieval_quality,latency_ms`. Missing measures are null and shown as **Not run**. Reading the file never triggers evaluation. |

**Question shape.** `Question{id,patient_id,doctor_id,text,category,status,created_at}`. Trim and reject blank or over 1,200 characters. Categories are `Symptoms`, `Treatments`, `Drug interactions`, `Preventive care`. Validate the category on both client and server. The optional attachment maps `{createdAt,areas:[{id,region,painType,severity,duration}]}` to `{created_at,areas:[{id,region,pain_type,severity,duration}]}`. The editor and restore path resolve IDs against the existing region catalog. The API requires distinct IDs, nonblank labels up to 120 characters, a listed pain type, strict integer severity 1–10 and trimmed duration 1–80 characters. Treat all map fields as untrusted data. Keep attachment tab-scoped. Do not persist it in questions, logs or history. A patient can remove or replace it before sending.

**Answer shape.** `Answer{id,question_id,text,sources,grounding_confidence,created_at,rating}`. Each `Citation{chunk_id,title,url,snippet}` resolves to an offered chunk. The plain text contains matching `[1]` markers. Keep older citation snapshots readable without fabricating missing IDs. `grounding_confidence` is nullable or 0–1. Render escaped text and safe parsed HTTP(S) links with no referrer. Do not render model HTML.

**Failures.** Return safe `{detail}` or sanitized validation details. Preserve the existing 400/422 validation, 401 sign-in/expiry, 403 role, 409 conflict, 501 unavailable, 5xx server and distinct network states. Add 404 missing, 429 limited with retry delay, 503 missing provider configuration and 502/504 provider failure/timeout. Keep the form recoverable. A 401 on an authenticated call clears the session once. A failed login stays on the form. A live Retry action returns the question to the composer for explicit resubmission. It never submits by itself.

### Database and privacy

Extend [the nine existing tables](../backend/alembic/versions/0001_initial.py) in place. SQLAlchemy owns persisted fields. API projections can omit or compute fields. Enable [SQLite foreign keys on every connection](https://docs.sqlalchemy.org/en/20/dialects/sqlite.html#foreign-key-support). Use one short transaction per mutation with its audit event where applicable. Release the DB transaction before contacting Groq.

| Relation | Keys, changes and invariants |
|---|---|
| `users`, `user_credentials` | Keep UUID PK, unique normalized email, role, creation time. One hash per user with `user_id` PK/FK. No password/hash in responses. Fix JWT algorithm to HS256, require a real secret and expiry, reject invalid subject/expired tokens. Preserve current client-side logout. |
| `patients` | Separate UUID PK, unique `user_id → users.id`. Add nullable `doctor_id → users.id` for the one assigned doctor. Set only through controlled local setup with a checked doctor role. Public doctor signup alone grants no patient access. No automatic assignment or new admin feature. |
| `questions` | Keep PK and profile/doctor FKs. Add `category`, `request_id` and nullable safe `reason`. Unique `(patient_id,request_id)`. Copy the current assigned doctor only where conversation sharing is enabled. `pending → answered / abstained / failed`. On duplicate or interrupted work never silently replay a pending call. Count only `answered` as answered. Filter on all four states. |
| `answers`, new `answer_feedback` | One answer per question via unique FK. Insert answer and set answered atomically. Keep JSON source snapshots, make grounding nullable. Feedback has `answer_id` PK/FK and a checked rating. One row per answer, deleted by its owner only. |
| `consent_settings` | Unique `(patient_id,data_category)`, three default-off rows per patient. Revocation removes doctor access on the next read. Body-report consent has no delivery side effect. Device preferences never populate profile data automatically. |
| `audit_log_entries` | Reuse actor, action, target and time for consent changes, authorized access and feedback mutations. Compute compactly displayed hash metadata from a canonical event and preceding hash using `hashlib`. No log contents from questions, answers, tokens or provider errors. No certification or tamper-proof claim. |
| New `menu_items` | `id` PK, `parent_id → menu_items.id` nullable, `role,path,label,icon,position`, unique `(role,path)`. Seed the 11 protected paths. Chatbot is parent of Body map. Render that child through the existing launcher and mark the parent current on map views. Sort siblings, allow only same-role registered routes and known icons. Reject cycles, missing parents and cross-role edges. Both shells consume the same list. |
| `pain_reports`, `conversation_memories` | Preserve existing data and migration history. Neither is a new write target. No redundant chat transcript, background memory extraction or permanent body attachment. The KB index contains no application rows. |

**Transition.** Back up an existing database before the future upgrade. For an unversioned `create_all` database verify schema equivalence before stamping `0001_initial`. Stop on mismatched schema or conflicting duplicate consent rows. Backfill unique request IDs and missing consent categories, keep historical unknown categories nullable and preserve existing IDs, hashes and sources. Test both a fresh database and a copy of the old schema with fixtures. Roll back via the verified backup if the migration fails. Never reset a user's DB.

**Session boundary.** Preserve per-user device preferences and onboarding. Use the existing credential interface with guarded storage and a temporary fallback. A JS-readable bearer remains a prototype risk. Use fictional data only. Keep demo identity separate from live credentials, never send a demo token, and use the exact `VITE_ENABLE_DEMO_DATA=true` build switch. Bind body context to the current user and tab. Use in-memory transfer when storage is blocked. Browser history must not resurrect removed health data. Cancel or ignore stale results on navigation, user changes and thread changes. Clear credentials, demo identity, health context and in-memory drafts on logout/expiry. No raw request logging, shared patient cache or health content in URLs.

## 6. Feature and test inventory

Each row records an acceptance case. Use the requirement ID as the case suffix, e.g. `AT-FUR-13C`. File references below are relative to `frontend/`. Keep the SRS §11.3 decision tables as boundary cases. See **Core delivery scope** for this phase's focused checks and the board for what ran.

### Public and common behavior

`/`, `/login`, `/signup`, `/forgot-password`, `/verify-email` · `src/app.js`, `auth/pages.js`, `components/` and `api/client.js` · UC-01, SCN-01, FS-01, FS-03.

| ID | System | Acceptance check |
|---|---|---|
| FUR-01 | SR-01A | Landing identifies all three roles, purpose, education and emergency limits. Label the preview as illustrative. |
| FUR-02 | SR-01, SR-02 | Navigate without reload, use Back/Forward and redirect unknown routes safely. |
| FUR-03 | SR-12, SR-13 | Patient and doctor signup, email, required fields, 7/8 boundary, confirmation and password visibility. |
| FUR-04 | SR-13A | No admin option. Reject manipulated roles in both form and API. |
| FUR-05A | SR-12 | Valid login returns bearer and role workspace. Invalid credentials show failure. |
| FUR-05B | SR-14 | Reload a valid identity through `me`. Discard expired or invalid credentials. |
| FUR-05C | SR-15 | Logout clears session health state and returns to login with confirmation. |
| FUR-05D | SR-16, SR-17 | Classify restore failure, network error and authenticated 401 without a redirect loop. |
| FUR-06 | SR-03 | Anonymous deep link retains its safe destination. Cross-role navigation explains the redirect. |
| FUR-07 | SR-13B | Reset/verify show **Unavailable in Phase 1**, return link and no email claim. |
| FUR-08 | SR-04, SR-05, SR-09 | Title, scroll, heading focus, identity, active menu, logout and demo flag on both layouts. |
| FUR-09 | SR-09, SR-10, SR-17 | Distinguish loading, empty, ready, failed, unauthorized, unavailable and fictional records. |

### Patient

`/patient/body-map`, `/patient/chat`, `/patient/consent`, `/patient/forum` · `body_map/`, `rag_core/`, `security/` and `forum/` · UC-02, UC-03, UC-04, UC-07, SCN-02, SCN-04, SCN-06, FS-02.

| ID | System | Acceptance check |
|---|---|---|
| FUR-10 | SR-19 | One-time onboarding per patient, skip, return from chat and blocked-storage fallback. |
| FUR-11 | SR-20 | Front/back head, face, torso, arms, legs, hands and feet via pointer, touch, Enter, Space and shortcuts. |
| FUR-12 | SR-20, SR-21 | Multi-select left/right joints, palm/back, fingers, top/sole, toes, heel, ankle, face and back. |
| FUR-13A | SR-21 | Edit two stable IDs independently. Revisiting one preserves the other. |
| FUR-13B | SR-22 | Missing type blocks review. All seven options round-trip, including Other / unsure. |
| FUR-13C | SR-21 | Default 5. Slider and steppers accept 1 and 10. Reject 0, 11, fractions and malformed restores. |
| FUR-13D | SR-22 | Whitespace duration blocks completion and focuses the first invalid control. |
| FUR-14 | SR-21A | Numeric chips, yellow/red/dark-red scale, pain patterns and labels agree. |
| FUR-15 | SR-22A | Edit, remove, clear all, reset and review every selected area before completion. |
| FUR-16A | SR-22, SR-23, SR-24 | Attach valid time and area fields. Reject unknown, duplicate or malformed areas. |
| FUR-16B | SR-24 | Retain through tab reload where possible. Replace, remove and logout survive Back and new login. |
| FUR-16C | SR-25 | Explicit demo preview returns with context. Live reports say unsent and make no delivery request. |
| FUR-16D | SR-25A | Identify patient-provided context. Never infer diagnosis, treatment or priority. |
| FUR-17 | SR-26A | Emergency redirection and educational limit visible before the composer. |
| FUR-18 | SR-26 | Test blank, 1,200 and 1,201 characters, all four categories, Enter/Shift+Enter and optional attachment. |
| FUR-19 | SR-27 | Demo adds one pending message and history item with **No answer was generated**. Unlinked live stays unsent. |
| FUR-20A | SR-28A | Escaped sample answer and local creation time remain visible. |
| FUR-20B | SR-28 | Clamp sample to 0–1. Limited below .55, Moderate from .55, Strong from .80. Show percentage. |
| FUR-20C | SR-28A | Inspect each source title, link and snippet. Reject unsafe schemes and unmatched markers. |
| FUR-20D | SR-28A | Keep **Source grounding is not medical certainty** on the answer. |
| FUR-21 | SR-28B | Helpful, Not helpful, accuracy concern and Retry show real provenance. Demo retry leaves sample unchanged. Live rating CRUD is owner-only. |
| FUR-22 | SR-28C | Category suggestions, search and status/category filters work. Distinguish empty, unavailable and live history. |
| FUR-23 | SR-29 | Device-only name, time zone, reminders, product updates, language and immediate compact layout per account. |
| FUR-24 | SR-30 | Three consent categories. Check loading, pending, saved, empty, failed and unavailable. Failed write retains old value. |
| FUR-25 | SR-31 | Fictional access history in demo, explicit limitation live. |
| FUR-26 | SR-31 | Deliberate deletion dialog opens, closes and never deletes. |
| FUR-27 | SR-36 | Demo search/filter, open, create/cancel topic, reply, report, privacy warning and session-only feedback. Live unavailable. |

### Doctor and administrator

`/doctor/dashboard`, `/doctor/chat`, `/doctor/forum`, `/admin/dashboard`, `/admin/security`, `/admin/forum`, `/admin/evaluation` · `dashboard/`, `patient_memory/`, `forum/`, `security/` and `eval/` · UC-05, UC-06, UC-07, SCN-03, SCN-05, SCN-06.

| ID | System | Acceptance check |
|---|---|---|
| FUR-28 | SR-32 | Queue totals, patient name/ID/question search, status, newest/oldest/status sort and open thread on table and cards. |
| FUR-29 | SR-33 | Label demo urgency, sort urgent → priority → routine then newest. No live urgency inference or controls. |
| FUR-30 | SR-34, SR-35 | Latest queue item per patient, search, `?patient=`, safe fallback, one chronological thread, participant/time/references. Empty loads finish. Late A cannot overwrite B. |
| FUR-31 | SR-35 | Read-only messages and replies-unavailable notice. |
| FUR-32 | SR-35 | Demo allergies, medicines, visit, problems and isolated 1,800-character consultation drafts. Live record unavailable. |
| FUR-33 | SR-36 | Doctor demo topic/reply/report workflows retain privacy warnings and session wording. |
| FUR-34 | SR-37 | Refresh queue, audit and evaluation concurrently. Render each settlement without waiting for the slowest or inventing counts. |
| FUR-35 | SR-38 | Demo user search, role filter, verification state, suspend/restore. Live unavailable. |
| FUR-36 | SR-38A | Every returned submission has status and time in table and card. Full fictional detail remains in demo. |
| FUR-37 | SR-38 | Demo-only user, volume, answer, helpfulness and category metrics. Live unavailable. |
| FUR-38 | SR-38 | Patient/doctor registration, posting and digest settings save for the demo session. Disable live edits. |
| FUR-39 | SR-39, SR-40 | Search actor/target/action/hash, exact action filter, time, compact/full hash values and verification-unavailable label. |
| FUR-40 | SR-36 | Admin demo hide/restore plus existing topic and reply controls. Live moderation unavailable. |
| FUR-41A | SR-41A | Retain the SRS Plain RAG and Agentic RAG descriptions as educational text. Label the latter outside scope. Only conventional RAG runs. |
| FUR-41B | SR-41A | Define accuracy, faithfulness, retrieval quality and latency. No model comparison. |
| FUR-41C | SR-41 | Status distinguishes checking, reachable, unavailable and failed. Retry checks status only. |
| FUR-41D | SR-41 | Each unmeasured value displays **Not run** even on HTTP 200. |

### Quality checks

| ID | System | Acceptance check |
|---|---|---|
| NFUR-01 | SR-04, SR-05, SR-17 | All 16 routes have one visible heading, one applicable current marker and consistent actions/states. |
| NFUR-02 | SR-04, SR-07, SR-08, SR-42 | Keyboard pass and accessibility scan. Focus, skip link, labels, live errors, modal Tab/Shift+Tab, Escape, focus return and arrow/Home/End tabs with one tab stop. |
| NFUR-03 | SR-05, SR-42, SR-43 | No page overflow at 320, 360, 380, 620, 800, 1050 and 1280 px. Cards at ≤620, mobile nav at ≤800. Check adjacent widths too. |
| NFUR-04 | SR-06, SR-30, SR-37 | Local feedback or busy state within 100 ms, including report, submit and retry. |
| NFUR-05 | SRS §8.1 | Record both baseline browser majors for Chrome, Edge, Firefox and Safari. Mark any unavailable run untested. |
| NFUR-06 | SR-25A, SR-26A, SR-28A | Safety copy, abstention and no inferred clinical labels on every patient flow. |
| NFUR-07 | SR-09, SR-10 | Flag absent/false/true. Check demo label on mobile landing and all auth views. No live failure substitution. |
| NFUR-08 | SR-03, SR-18 | Hostile strings, attributes and URLs, rejected cross-role requests, protected deep links and JSON headers. |
| NFUR-09 | SR-29, SR-31, SR-36 | Fictional identities, local storage wording, privacy warning, no health context left after logout. |
| NFUR-10 | SR-17, SR-24, SR-30, SR-37 | Block storage, fail writes, inject network loss and mixed service results. No false success. |
| NFUR-11 | SR-21, SR-23, SR-33 | Deliberately different account/profile UUIDs, corrupted context and absent urgency. |
| NFUR-12 | SR-45 | One HTTP boundary, separate domain views, passing syntax checks and production builds. |
| NFUR-13 | SR-06, SR-44 | Notices default to 4.5 s, pause on hover/focus, resume and dismiss. Cap non-progress motion at 300 ms, reduced motion at 1 ms, disable smooth scrolling. |
| NFUR-14 | SR-29 | Arabic preference persists while English/LTR presentation remains. |
| NFUR-15 | SR-11, SR-46 | Serve static build and open each deep link directly. Change API origin without a source edit. Ensure `/api` never returns the SPA. |

## 7. Delivery order

[BOARD.md](BOARD.md) lists current file ownership and results. Sol owns shared contracts and integration.

| Work | Dependency | Finish condition |
|---|---|---|
| L5 · RAG and questions | Index and access contracts ready. Optional map payload is already defined. | One-call cited answer, zero-call abstention, own history and feedback CRUD. |
| L4 · Map handoff | Existing view and map shape | Attach, remove and return to chat. Keep unsent and preview behavior. |
| L6–L7 · Review and operations | Access predicates and question schema | Authorized doctor queue and threads, metadata-only admin views and honest evaluation status. Preserve current demo behavior. |
| S2 · Integration | Core routes wired | Run focused checks above, review the diff and record results and deferred checks. |

### Regression gates for the new work

Keep existing validation and defect cases for signup/login/me, duplicates, wrong passwords, role rejection, admin signup and health/OpenAPI. Replace the field-mirroring assertion with public response tests. Run validation and defect cases in each owning test folder. Use an isolated temporary DB and stub the provider in CI. Record actual results only after execution.

| ID | Unit or integration scenario | Required result | Trace |
|---|---|---|---|
| UT-01 | Identity lookup with unequal IDs, absent patient, stale JWT and legacy password | Correct profile or safe failure. Existing login survives migration. No secret in JSON. | FUR-05B, NFUR-11 |
| UT-02 | Menu builder on each role, disabled/unknown route, cycle and wrong parent | Only a valid role tree renders. A hidden link never authorizes access. | FUR-06, FUR-08 |
| UT-03 | Map parser with duplicate IDs, type Other, blank duration, string/decimal severity and blocked storage | Same validated state in editor and chat. Removed data stays absent. | FUR-13A, FUR-16B |
| UT-04 | Temporary text, fake deterministic vectors, duplicate passage, overlong input, deleted source and failed rebuild | Stable top three, correct attribution, stale rows removed on success and old index intact on failure. Zero remote calls. | FUR-20C, NFUR-12 |
| UT-05 | Empty/weak evidence, no floor, invalid identity, withheld permission, obvious identifier or unsafe request | No provider calls. Distinguish denied, unavailable and abstained outcomes. | FUR-17, NFUR-06, NFUR-09 |
| UT-06 | Supported input through a recording SDK fake, double click and replay | One request total for that key, locked model, no tools, only permitted fields. Markers resolve to immutable snippets. | FUR-18, FUR-20C |
| UT-07 | Bad JSON, foreign label, fabricated quote, partial output or unsafe instruction in source | No unsupported answer or score. No repair call. Inspect generated text and links for injection. | FUR-20D, NFUR-08 |
| UT-08 | Missing key, timeout, provider errors and 429 | No model switch or automatic retry. Honest state, no secret leakage. Retry delay honored. | FUR-09, NFUR-10 |
| UT-09 | Prove POST, GET, PUT, DELETE feedback across reload, repeated POST, second patient and unrelated doctor | 201/200/200/204, then 404. Reject duplicates and foreign access. No extra generation. | FUR-21, NFUR-08 |
| UT-10 | Two doctors, revocation, unassigned account, admin and out-of-order responses | No unauthorized rows, stale message or patient text in admin output. | FUR-24, FUR-30, FUR-36 |
| UT-11 | Empty, failed and slow parallel services plus missing scorecard | Independent cards, accurate counts, no evaluation execution. | FUR-34, FUR-41D |
| UT-12 | Upgrade empty and old databases, then load nested routes with both build flags | No data loss, working auth and SPA fallback, no doubled API prefix or accidental demo. | NFUR-07, NFUR-15 |

**Checks for this phase.** Run `ruff check backend shared/python` and `pytest backend/tests -q` with the existing disposable fixtures. If the schema changes again, repeat the fresh and legacy upgrades. In `frontend/` run `npm run lint`, `node --test` and both production builds. Exercise core journeys with fictional data and a fake provider as described above. Live Groq and the owner index need a separate authorized check. The browser and accessibility matrices remain available for the redesign.

## 8. Course evidence

Use the Phase II 100-point rubric and Fall 2026 SDD template for grading and structure. The official notice requires handwritten HTML, CSS and JavaScript without design platforms. Keep Vite as tooling. In the course notes, the 2025 Project Plan mentions PHP and old dates while Project Regulation p. 2 permits language choice. Retain Python per the existing project and use the additional engineering criteria on pp. 4–5. Do not import 2025 deadlines or combine the two grading totals.

| Graded item | Marks | Required evidence in the later submission |
|---|---:|---|
| Diagrams | 15 | Template §3 figures 1–5. Context with external actors and Groq, use cases UC-01 through UC-07 and detailed UC-03, activity with abstain/error branches, sequence with zero/one call, class diagram with operations and multiplicities. Add the small MVC architecture view from §2 for regulations. |
| Data design | 5 | Template §4, figure 6 ERD with keys, optionalities, self-reference, feedback and consent constraints. Distinguish stored rows from derived thread views. |
| UI | 5 | §5 figure 7. Current auth, form, dashboard and evidence screenshots, mobile equivalents and unavailable states. Use fictional data. |
| Implementation | 10 | Demonstrate working MVC, OOP, role-specific dynamic menu and complete supported journeys against the same design. |
| Validation | 5 | Show invalid forms, server checks, ID mismatches and invalid citations. |
| CRUD operations | 5 | Demonstrate rating creation, reload, change and removal against the DB. |
| Design pattern | 5 | Show both participants and tests for Adapter and Strategy in §2. |
| Authentication | 5 | Signup/login/me, logout/expiry, controlled admin and server RBAC with record-level denial. |
| Clean code | 5 | Paired before/after examples, one contract, readable functions and passing checks. |
| Test | 10 | §6.1–6.2 tests with ID, class/function, setup, expected, actual/status and SRS link. Include both validation and defect evidence. |
| Plan & task distribution | 5 | Template front matter, milestones and student contributions below. |
| GitHub | 5 | Actual feature branches, attributable changes, reviews and CI evidence. No invented history or publication by this plan. |
| Individual discussion | 20 | Every student walks one request through UI, controller, model, DB and failure case and explains both patterns and the evidence boundary. |
| **Total** | **100** | Use consistent names in all figures, contracts and tests. |

**SDD handoff.** Fill cover, team, contents, project plan, then §1 purpose, overview, scope and glossary. Suggested start/finish windows are design D1–D1 (S0), setup D2–D2 (S1), implementation D3–D6 (L1–L7 in dependency order), integration D7–D7, testing/refactoring D8–D9 and delivery D10–D10 (S2). Replace relative days with actual dates when scheduled. Retain the submitted SRS, proposal if available, testing document, software and final report. Do not resurrect locally deleted drafts.

| Technical owner from README | Branch | Proposed contribution | Estimate / state |
|---|---|---|---|
| Mostafa Wael | `feature/rag-core` | Owner's KB, evidence path, citations and integration | 3 student-days, planned |
| Ziyad Mohamed | `feature/security-consent` | Authentication, permissions, consent and audit | 2 student-days, planned |
| Adham Ahmed | `feature/body-map` | Region validation, interactions and context transfer | 2 student-days, planned |
| Omar Yassen | `feature/patient-memory` | Authorized thread projection, patient isolation and note preview | 2 student-days, planned |
| Noureldin Ahmed | `feature/swe-lead` | Menus, dashboards, forum, evaluation and test coordination | 3 student-days, planned |

The agent lanes support these responsibilities. They do not replace student contributions. Check Ziyad's ID against the roster before submission because the README and SRS differ.

**Best Project Rules.** Explain the value of structured context, transparent sources and controlled review against the similar systems in SRS §4. For the optional distinction, record a human-reviewed comparison against manual source lookup on the owner's own approved questions, without changing models. Record relevant-source hits in the first three results, correct answers against reviewed expectations, supported claims divided by claims checked, abstentions and end-to-end latency. Report sample size, method, missing values and limitations. Use only actual observations in a short paper covering problem, design, implementation, experiments, results and conclusions. No extra evaluation service, corpus work or automated grading.
