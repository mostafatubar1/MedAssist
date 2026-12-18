# MedAssist · Phase II

## PHP migration · 18 December 2026

[Authorized implementation plan](../MIGRATION.md) · [Release and rollback evidence](../docs/PHP-MIGRATION-RELEASE.md) · [Independent browser evidence](../tests/browser/README.md)

| Gates | Owners and verified result |
|---|---|
| P0–P2 · Contract, runtime and storage | Sol froze 52 API operations and two probes, plus working-tree source hashes. Symfony booted through Apache and PHP-FPM. Fresh and populated 0002/0005/0006 fixtures passed adoption, repeated marking, integrity, foreign keys and restored backup checks. Divergent schema was rejected. |
| P3–P5 · Worker, access and questions | Luna High ported the worker and account lifecycle. Sol integrated authenticated loopback, role enforcement, audit, reservations, validated citations and terminal question history. R1 and R2 checked existing credentials, recovery, last-admin protection, duplicate dispatch, pending history, map limits, upstream failures and stale results. |
| P6 · Clinical | Luna High ported clinical queues, notes and FHIR under Sol review. R3 verified two disposable charts, denied cross-patient reads, conditional create, uncertain delivery, read-back and safe retry. Doctrine records a chart binding for new exports. |
| P7–P8 · Community, feedback, admin and evaluation | Luna High completed L1–L3. Sol integrated transactional admin writes and private evaluation. All 54 HTTP operations reached their expected statuses across both stacks in 88 scenarios, including response-schema validation and metadata-only review. |
| P9 · Browser | Terra High independently covered 17 routes at 1280 and 320 px and verified core account, question, map, clinical, community, directory and review workflows. The narrow evaluation and SVG locator issues were rechecked. Sol repeated selected workflows against the corrected legacy fixture and tested the production build on the candidate. |
| P10 · Local release rehearsal | Passed with a separate verified SQLite backup, the Apache/FPM deployment fragments, and an isolated worker using the real local encoder with synthetic evidence. The stopped PHP candidate's post-write records and sessions were readable by the old runtime. Locked production dependencies and independent suites passed. No owner-store cutover or external deployment has taken place. |

Local checks passed with 32 PHPUnit tests, 17 private-worker tests, 65 legacy tests, and 16 frontend Node tests plus lint and both demo-flag builds. The owner database, frontend source, legacy launch paths and local work are retained. External SMTP, institutional FHIR and live Groq/corpus measurements remain separate. Frontend redesign is a separate phase.

## Audit remediation · in progress

[Consolidated implementation plan](../docs/AUDIT-IMPLEMENTATION.md)

| Writer | Paths | Acceptance |
|---|---|---|
| Sol | Backend, shared schemas, API client, auth, question composer, clinician views, operations dashboard, integration and plan | Preserve server authorization and privacy. Prove question reliability, tracking, review provenance and role journeys. |
| Terra · forum | `frontend/forum/page.js` and forum-only styles | Read-only state, preserved drafts, report form, moderation navigation and desktop reflow. Coordinate API additions with Sol. |
| Terra · map | `frontend/body_map/page.js`, `frontend/body_map/view.css`, and `frontend/components/public-home.js` plus anatomy presentation assets if practical | One keyboard stop per overview destination, preserve manual public pause, inspect and fix mesh seams where safely reproducible. Coordinate the attachment contract with Sol. |
| Terra · preferences | `frontend/security/page.js`, `frontend/components/navigation.js` and focused navigation tests | Discover doctor questions from both menus and clarify the saved language preference and unavailable body-map report sharing. |

**17 Dec · desktop UX audit complete.** Sol covered public workflows and cross-role checks. Three Terra High agents audited patient, doctor and administrator workflows in isolated Chromium sessions. [UX audit](../UX_AUDIT.md) records 17 pages, 18 findings and linked screenshots. The migrated disposable stack uses local mail and synthetic question evidence.

**17 Dec · assessment audit in progress.** Astra owns this board, `AUDIT.md`, startup, browser checks and §6. Terra A traces §§1, 2, 7 and Terra B traces §§3–5, 8 and the description, both read-only. Check each `professor.txt` criterion against live paths, persistence and disposable tests. No product changes or external services.

## Completion pass · 17 December 2026

| Path | Writer | Acceptance |
|---|---|---|
| `backend/eval/`, `backend/tests/eval/`, `frontend/eval/`, `frontend/dashboard/page.js` | Luna Medium | Done. The admin views show reviewed results, sample size and missing measures through the existing contract. |
| Question controller, question UI and tests, setup, docs and integration | Sol | Done. Failed approved submissions remain visible across reload. Related drafts update as the question changes. Local verification email works on Windows. |

- The attached archive supplied a compatible 10,690-passage index, matching encoder, 1,166 source files and review reports. Git preserves the exact bytes of the supplied artifacts. Retrieval remains subject to the owner's approved cutoff.
- Ruff, 61 backend tests, 16 Node tests, frontend lint and both builds passed. The Vite 6.4.6 audit reported zero findings. Edge verified failed question tracking after reload, editable related drafts and the absent, reviewed and invalid evaluation states at 320 px. Windows signup created an email in a mailbox with restricted permissions. TestClient and Three.js build warnings persist. Live Groq, SMTP and FHIR were outside this pass.
- A subsequent authorized live patient test exposed a rejected model response. The Groq adapter now requests strict structured output and specifies third-person claims. The retest displayed a MedlinePlus citation matching the local index, and the cited answer remained in submission history after reload. Ruff and all 61 backend tests passed after the adapter change.
- Submission history now stacks answer text, numbered sources and feedback. The existing patient answer used a full-width source card at desktop and 320 px in the browser. Frontend lint, 16 Node tests and the live-mode build passed.
- The chatbot refresh shares source cards and rating controls between live and saved answers. Edge fixture checks at 1280 px and 320 px passed for permission, source links, feedback focus and selections, retry drafts and history. Both frontend builds, 16 Node tests, Ruff and 61 backend tests passed.

**17 December 2026 · Phase II verified in the local tree.** [Requirements](../professor.txt) · [Phase II trace](../docs/PHASE-II.md) · [Run instructions](../README.md)

| Lane | Writer | Status |
|---|---|---|
| Startup, contracts, migrations, integration | Sol | Root dotenv, pinned Vite port, readiness, migration and API/client wiring. |
| Identity | Luna High | Verify/resend/reset, admin invitations, token revocation. Auth handoff complete. |
| Anatomy | Luna High | Neutral pelvis geometry, regenerated poster and region mesh selection. Browser handoff complete. |
| Community and admin views | Luna Medium | Persistent forum and moderation, admin directory and settings, usage and feedback review. Handoff complete. |
| Questions, operations backend, consultation notes | Sol | Role-scoped questions, independent feedback, admin controls and chart integration. |

## Decisions

- Use the existing FHIR R4 endpoint plus an operator-verified chart crosswalk. Confirm conditional document creation by read-back. Use a private local mail outbox or configured SMTP. The default development stack requires neither an EHR deployment nor a mail container.
- Keep questions immutable and author-owned. Keep doctor assignment and current patient consent for clinical threads. Audit consult exports and admin writes with metadata only.
- Preserve local index, owner source documents, adapter, Groq 120B, per-question permission and zero/one-call behavior. Demo remains explicit.
- Preserve all original routes and add the doctor question workspace. Keep model, poster and viewer work under one owner until handoff.

## Verification

- FHIR R4 against HAPI synthetic charts confirmed read-back, one new document in the target chart, the second chart unchanged, duplicate export returning the original ID, and denial of mismatched and revoked access.
- Ruff, 58 backend tests, 16 Node tests, frontend lint and both Vite builds pass. Fresh and populated migrations pass and Alembic reports no model drift. Retrieval and Groq adapter hashes match the pre-change snapshot.
- Chromium passed verified signup and reset, session restoration and revocation, patient sharing/citations/feedback, editable related drafts and history filters, private doctor questions, note create/reload/edit/delete, patient posting, doctor replies and reports, admin report resolution/moderation, directory changes, enforced posting settings and feedback review. Patient chat, doctor threads and admin directory fit at 320 px and 1280 px.
- Chromium checked front, back, oblique and exploded views and verified mouse and emulated-touch picks of Right upper chest. Keyboard opened the torso detail. The right upper chest report remained intact when attached to chat. Fine seams remain in the source anatomy mesh and the lazy Three.js chunk retains its existing size warning.
- SMTP delivery, live Groq and owner corpus quality were outside the fixture acceptance. Institution-specific FHIR credentials and write permissions remain deployment inputs.

<details>
<summary>Astra audit and original implementation plan</summary>

## First priority · account creation

The default API refused connections on port 8000. Chromium reproduced “The MedAssist service could not be reached.” On a freshly migrated disposable SQLite database, the same live build returned **201** for both roles, opened patient onboarding and the doctor dashboard, then restored both via **200** from `/me`. Duplicate email gave **409**, a reserved `.test` domain **422**. Demo signup opened a fictional session with **zero** signup requests ([form](../frontend/auth/pages.js#L76)). No original request trace establishes which case the owner hit.

- [Backend configuration](../backend/config.py) reads the process environment. Bare startup failed the JWT check. The root secret meets the length check, but sourcing line 10 with Bash treats the spaced numeric `RAG_MIN_SCORE` value as a command. This can stop strict scripts or leave the threshold unset. It does not control signup. The example JWT assignment is also malformed and too short. Local SQLite reports migration `0002_functional`.
- **Proposed fix** — one root startup path using [python-dotenv](https://github.com/theskumar/python-dotenv#file-format) before settings for API, CLI and Alembic, with explicit environment/test values winning. Keep the owner's values intact. Correct the example, document migration and check API health plus schema readiness. Pin Vite to 5173 or allow the exact selected origin. Preflight passed on 5173 and failed on 5174. [Vite](https://vite.dev/guide/env-and-mode) runs in `frontend/`. Keep demo off, diagnose network errors separately and only report duplicate email for an actual unique-email collision.

## Work order and single writers

Start **S, M and V** together once implementation is authorized. Start **A, Q, C, F, D** in parallel as Sol publishes each contract. Each Luna owns its domain tests. Sol reviews all diffs, coordinates shared changes and records acceptance. No commits or pushes without authorization.

| Work | Owner and exclusive paths | Dependency and completion check |
|---|---|---|
| S · startup and contracts | Sol High · root setup/docs, `backend/{config.py,main.py,models.py,alembic/,requirements*.txt}`, `shared/`, `frontend/{api/client.js,config.js,vite.config.js,src/app.js,components/navigation.js}` | First reproduce clean startup. Publish migrations, Pydantic/OpenAPI, client methods, permissions and menu entries incrementally. Test fresh and populated upgrades. |
| M · anatomy | Luna High · `frontend/{public/anatomy/,components/anatomy.js,body_map/,THIRD_PARTY_NOTICES.md}` | Existing viewer events and catalog. Prove mesh, hover, tap and attachment agree. |
| V · styling | Luna Medium · `frontend/{src/styles.css,components/public*,components/shell.js,components/ui.js,index.html}` | Independent. Coordinate poster path with M. Review every route after integration. |
| A · identity | Luna High · `backend/{auth/,security/}`, `frontend/{auth/,security/}` | S account, token, settings and permission contracts. Prove recovery, suspension and revocation. |
| Q · questions | Luna High · `backend/rag_core/router.py`, `frontend/rag_core/` | S ownership migration. Both roles ask, track and rate their own answers. Preserve patient chat and zero/one calls. |
| C · records | Luna High · `backend/{patient_memory/,ehr/}`, `frontend/patient_memory/` | S note/consent contracts and A identity. Probe synthetic OpenEMR capabilities early. Verify chart write separately. |
| F · community | Luna Medium · `backend/forum/`, `frontend/forum/` | S posting policy and report contract. Verify reload, ownership and moderation. |
| D · operations | Luna High · `backend/{dashboard/,eval/}`, `frontend/{dashboard/,eval/}` | S settings and review contracts. Integrate A assignments, Q feedback, F posting controls. Check aggregates against known rows and reject unauthorized mutations. |
| Integration and course evidence | Sol High · `.coord/`, `docs/`, CI and cross-domain tests | After each handoff verify permissions and persistence. Final review against all 100 marks. |

<details>
<summary>Feature audit and minimum implementation by professor requirement</summary>

1. **Registration and authentication.** [Signup, login and identity](../backend/auth/router.py), Argon2, JWT, database roles and hierarchical menus work with the API running. Admin creation and doctor assignment are [CLI-only](../backend/auth/setup.py). Verification and recovery are placeholders. Keep the first admin bootstrap and add invite-only admin registration, satisfying SRS FUR-04. Change signup and its browser consumer together so a pending user receives no workspace token. Use one purpose-bound token table with random [secrets](https://docs.python.org/3.12/library/secrets.html), digest, expiry and atomic single use. Gate normal access on [verification](https://cheatsheetseries.owasp.org/cheatsheets/Email_Validation_and_Verification_Cheat_Sheet.html), provide resend and a migration path for existing users. Use generic, throttled [reset requests](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html), trusted link origin and versioned JWT invalidation on reset or suspension. Test expired, reused and wrong-purpose tokens. Use [SMTP](https://docs.python.org/3.12/library/smtplib.html) with [Mailpit](https://github.com/axllent/mailpit) locally. Real delivery needs configured SMTP.
2. **Admin and analytics.** [Queue](../backend/dashboard/router.py) exposes metadata and the audit log works. Users, settings and numbers are [demo-only](../frontend/dashboard/page.js). Evaluation returns no run. Add user invite/list/edit/archive, suspend/restore, doctor assignment and last-admin protection. Enforce persisted registration and posting switches server-side. Keep question oversight to status, time, ID and review flags. Use [SQLAlchemy aggregates](https://docs.sqlalchemy.org/en/20/tutorial/data_select.html#aggregate-functions-with-group-by-having) for distinct submitters, daily volume by role/category/status, answer rate and rating counts. Show date range, denominator and empty states. Measure accuracy as correct divided by adjudicated answers on a labelled sample, with sample size and coverage. Show “Not measured” until reviewed.
3. **Submission and tracking.** [Patient questions and history](../backend/rag_core/router.py) persist. Doctors only read assigned, currently consented [threads](../backend/patient_memory/router.py). Add a separate doctor composer using the same API. Backfill author user ID from patient profiles, constrain unique requests by author and request ID, allow patient links to be absent for doctor questions. Preserve the assigned doctor field for sharing only. Derive authors from the session, scope history and feedback to authors, reject doctor map payloads and exclude private doctor questions from patient threads. Filter pending, answered, abstained and failed. Keep cited submissions immutable. Test both cross-role isolation and loss of access on reassignment or consent revocation.
4. **Evidence and answers.** The patient path retrieves, abstains, validates and persists in fixture tests. Live quality is unmeasured. Preserve the [Groq Adapter](../backend/rag_core/answer.py), retrieval, threshold and owner index. Original educational question, per-request permission, bounded local excerpts, zero calls on insufficient evidence, at most one Groq `openai/gpt-oss-120b` call, checked citations and safety notices. No runtime agents, retries, new corpus or model changes. Keep identity, history, notes and maps out of provider requests and logs. Citation checks alone cannot establish correctness.
5. **Filtering and related questions.** [Chat](../frontend/rag_core/page.js#L46) stores categories and filters saved results. Categories do not steer generation. Suggestions are demo-only. For both roles filter saved answers by symptoms, treatments, drug interactions and prevention. Rank distinct prior questions locally using the selected interest, shared words and recency from the user's own history. Exclude the current question. Offer reviewed, generic category starters for empty history, separate from demo data. Selecting a suggestion populates an editable draft and requires fresh permission.
6. **Consultations and notes.** [Record and note UI](../frontend/patient_memory/page.js) is fictional. Add persistent patient-linked note CRUD with author checks, current assignment, specific consent, optional answer reference and metadata audit. Demonstrate [OpenEMR SMART launch](https://github.com/openemr/openemr/blob/master/Documentation/api/SMART_ON_FHIR.md#ehr-launch) with two synthetic charts. Use [Authlib code flow with PKCE](https://docs.authlib.org/en/stable/oauth2/client/http/index.html), state, trusted issuer and server-side tokens. Match clinician and chart to local identities before displaying authorized answers. Verify installation scopes, then explicitly confirm [chart document upload](https://github.com/openemr/openemr/blob/master/Documentation/api/STANDARD_API.md#example-5-upload-document) of clinician text only. Reopen A and verify one document, B unchanged. Deny revoked or mismatched access. Mark timeouts unconfirmed. Local saves alone do not prove integration.
7. **Forum and moderation.** [Topics, replies, reports and hide/restore](../frontend/forum/page.js) are in memory. Persist topics, replies and reports. Reuse the screens with search, plain-text rendering, owner CRUD, admin report resolution and audited hide/restore. [Check authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) and visibility on every read/write including direct IDs. Never import chart or chat content.
8. **Feedback.** Patient answer feedback already supports full CRUD. Preserve legacy ratings, allow usefulness and accuracy concerns independently and reuse author checks for doctors. Give admins aggregate concerns by source/category and a review queue with resolution and follow-up status. Hand quality findings to the owner for manual review. No automatic KB edits or training.

</details>

<details>
<summary>Frontend acceptance and pain context</summary>

- Dark defaults and [cinematic landing](../frontend/components/public-home.js) already exist. Reuse the palette, typography, spacing, focus and error states throughout. Reduce repeated headings and helper text. Keep clear actions, privacy, emergency and demo notices, pause and reduced motion.
- The GLB has 51 meshes but only seven broad skin groups. The pelvis includes the explicit geometry. Remove those faces offline, rebuild a smooth neutral closed surface, inspect all angles and exploded mode, regenerate the shared poster and retain attribution. Never leave the original shape hidden under another layer.
- Replace [coordinate guesses and dots](../frontend/components/anatomy.js#L45) with individually selectable skin meshes tagged by catalog ID or explicit detail target. Check seams, patient left/right, front/back, joints and digits on desktop and mobile. Use one [Three.js nearest-hit raycast](https://threejs.org/docs/pages/Raycaster.html) over visible selectable surfaces for hover and tap. Highlight the entire matching patch, distinguish active and saved selections, clear hover on exit/drag and disable picking during explosion. Verify selection after rotation and reassembly, keyboard and SVG/WebGL fallback.
- Preserve `BODY_MAP_REGION_CATALOG`, [tab and user scoped storage](../frontend/body_map/storage.js), pain type, severity and duration. Test multiple selections, edit, attach, reload, remove, Back/Forward and account switching. Only chat serializes optional `body_map` to the local API. Only region labels inform retrieval. Never persist maps in the database or URLs. Doctor report delivery remains a separate 501 stub.

</details>

<details>
<summary>Phase II evidence and verification</summary>

- **Diagrams 15, data 5, UI 5.** Phase I context, use cases and prototypes exist. The current tree lacks a finished Phase II SDD. Trace changed SRS IDs to actors, key use-case flows, activity, sequence, class and MVC architecture diagrams, storage rationale, ERD with keys/cardinalities and current dashboard, form and auth screenshots.
- **Implementation 10, validation 5, CRUD 5, patterns 5, authentication 5, clean code 5.** Demonstrate complete role journeys, Pydantic and DB constraints, access denials, feedback and forum CRUD, the Groq Adapter and [queue sorting Strategy](../frontend/dashboard/page.js#L10). Keep handwritten views, one API client and explicit demo boundaries.
- **Tests 10, planning 5, GitHub 5, individual discussion 20.** Record test IDs, inputs, expected/actual results and SRS links. Use [README student ownership](../README.md#team-ownership) for dated milestones, estimates, status, attributable technical work and individual walkthroughs. Preserve real GitHub issue, PR and CI evidence. Many deliverables are untracked. Do not claim local work is published.
- Treat older conflicting weights and the 2025 PHP schedule as historical. Track Best Project Rules separately for baseline comparison, retrieval quality, reviewed accuracy and a technical paper with measured results and limitations. Use only owner-supplied evaluation material under separate authorization.
- **Audit checks passed** — Ruff, 50 backend tests on disposable data, frontend lint, 15 Node tests, both Vite builds in a temporary copy and focused Chromium signup checks. Existing TestClient deprecation and large Three.js chunk warnings remain. No live Groq, owner index, SMTP, EHR or new full visual matrix tested. Re-run the AGENTS.md suite and browser checks for each affected journey before acceptance.

</details>

<details>
<summary>15 December · previous frontend board and 14 December functional handoff</summary>

# MedAssist · frontend board

**15 December 2026 · [Frontend overhaul](FRONTEND.md) implemented.** Dark theme, cinematic landing and 3D map with optional exploded views are integrated.

## Shared decisions

- Preserve the local tree and all 16 routes. Freeze `frontend/api/client.js`, Pydantic/OpenAPI, backend, auth, RBAC, ownership, consent and demo boundaries. Use the [plan](FRONTEND.md) for visual direction and source licenses.
- The viewer receives active/selected IDs and emits a catalog ID or drill target. The map owns validation and tab-scoped `{createdAt, areas:[{id,region,painType,severity,duration}]}`. Chat alone serializes optional `body_map` for the existing local API. Only labels inform local retrieval. No map in URLs, logs, database or Groq.

## Parallel assignments

- **Luna High · anatomy · delivered.** `components/anatomy.js`, `public/anatomy/`, dependency and notices. A 2.19 MB local BodyParts3D GLB and 33 KB still. `mountAnatomy(host, { mode, onPick, onUnavailable })` returns `dispose`, `setView`, `setSelection`, `setExploded` and `setPlaying`. Picks emit `{ id }` or `{ drill }`. Assembly restores rest transforms. Reports remain intact in exploded view, and picks resume on reassembly.
- **Luna High · map · delivered.** `body_map/page.js` and `body_map/view.css`. Whole-body 3D, 2D detail and keyboard paths share the existing reports and attachment. A missing model or lost WebGL context falls back to 2D.
- **Luna Medium · public · delivered.** `components/public-home.js`, `auth/pages.js` and `components/public.css`. One wordmark and motion control. Reduced motion uses the still without requesting Three.js on entry.
- **Sol · integration · delivered.** Shared styles and shell, route lifecycle, settings, community and dashboard polish. Reviewed captured desktop and mobile screens. Fixed card contrast, a 320 px chat overflow, figure clipping, poster overlap and tab focus after redraw.

## Integration and verification · Sol

- Chromium 156 verified mouse and emulated touch picks, shoulder laterality, 2D keyboard and failed-model fallback, review, chat attachment and removal across history, role redirect and demo opt-in. Doctor queue search and thread, admin questions/audit and patient consent toggle passed with fixtures.
- All 16 routes rendered at 320, 390, 800 and 1280 px with one page heading and no page-level horizontal overflow. Reviewed landing, authorization, map, patient chat and role workspace screenshots.
- Ruff, 50 Python tests, frontend lint, 15 Node tests and both Vite builds passed. Backend/shared, browser API client and patient chat source match the pre-edit hashes. The lazy Three.js chunk is 193 KB gzip and triggers Vite’s minified-size warning. Browser performance on physical mobile hardware remains unmeasured.

<details>
<summary>14 December · completed functional refactor, contracts and historical checks</summary>

# MedAssist functional refactor

**14 December 2026.** Finish the core flows with the existing interface.
Continue directly to integration. Defer the redesign, visual polish, exhaustive
browser checks, optional deployment work and course artifacts.

| Status | Owner | Work |
|---|---|---|
| Done | Sol | Shared OpenAPI contract and browser client, migrated SQLite fixtures, fresh and legacy upgrade checks. |
| Done | Luna Access and Sol | Existing login, Argon2 rehash, profile ID, role menus, consent and metadata audits. 16 targeted API tests passed. |
| Done | Luna View | Existing routes and shared browser session safeguards. Both builds and focused browser checks passed. The remaining baseline layout and contrast issues are deferred. |
| Done | Luna Index | Local build/search/inspect with pinned FastEmbed encoder. Eleven tests and an offline CLI smoke passed on disposable nonmedical material. |
| Done | Luna Map | Validated tab-only attachment, removal across browser history and reserved undelivered report. |
| Done | Luna Questions and Sol | Approved questions, local evidence, one Groq completion, checked sources, persisted history and feedback CRUD. |
| Done | Sol | Doctor threads and queue, admin metadata and evaluation status. Focused API tests covered thread sorting, consent revocation, role isolation and empty status. |
| Done | Sol | Integrated the lanes and verified the normal journeys below. |

## Contracts

- One browser HTTP client at `frontend/api/client.js`, one contract in
  `shared/python/schemas.py`. `context.user` and `context.isDemo` identify the active session.
- `backend.security.access` provides `get_patient(db, user)`,
  `doctor_can_view_patient(doctor_id)`, `patient_has_consent(category)` and
  `append_audit(db, actor_id, action, target_id)`. Match question assignment as
  well as current patient assignment and consent. Admin queue returns metadata.
- `KnowledgeIndex.load().search(question, region_labels=())` returns up to three
  `{chunk_id,title,url,text,score}` hits. No usable evidence means no generation.
  Missing or corrupt local artifacts raise `IndexUnavailableError`. Over-window
  input raises `QueryTooLongError`.
- The map exposes `BODY_MAP_REGION_CATALOG` from `frontend/body_map/page.js`
  and `readBodyMapContext(userId,catalog)`, `clearBodyMapContext(userId)` from
  its storage module. Keep it in the active tab. Local retrieval gets region
  labels only. The provider and database receive no map.
- Require explicit approval for each non-identifying educational submission.
  Only Groq `openai/gpt-oss-120b`, no retries or model switching. Reserve each
  request ID once, validate citations, and keep feedback scoped to the owner.
  Keep the local KB owner-managed. Use no live Groq or owner index in tests.

## Verified

- Ruff, 50 Python tests, frontend lint, 15 Node tests and both Vite builds passed.
  A clean npm install reproduced the frontend checks. Fresh and populated
  SQLite upgrades passed. Original documents, migration 0001 and the Git
  index matched the pre-refactor snapshot.
- The core flow used the pinned local encoder, nonmedical fixtures and a fake
  Groq SDK. Withheld permission and insufficient evidence caused zero calls.
  One approved submission produced one cited answer. Duplicate submission,
  persisted feedback CRUD, patient isolation, consent revocation and admin
  metadata restrictions passed. Chromium verified signup, submission,
  source link, rating and reading the saved result after refresh.
- The focused Chromium demo flow verified keyboard map selection, attachment
  and removal across Back/Forward. Live Groq, the owner's corpus, optional
  deployment, exhaustive browser checks and remaining layout/contrast work
  were deferred.

[PLAN.md](PLAN.md) holds the preceding design and requirements trace.

</details>

</details>

</details>
