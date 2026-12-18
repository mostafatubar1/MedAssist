# MedAssist gap assessment

17 December 2026 · Local tree at `c7ca475a34e9` · Scope limited to the [description and all 16 feature bullets](professor.txt).

**The biggest functional gap is access for doctors.** Both roles can submit questions and receive cited responses, but the doctor navigation silently removes the only link to that workspace. The largest evidence gap is answer quality. Contradictory claims passed citation checks in synthetic probes, and the dashboard can show 100% accuracy from one assessment made without seeing the answer.

## Priorities

| Order | Finding | Effect and remaining effort |
|---|---|---|
| 1 | §3 · Missing doctor menu entry | Blocks normal access to submission, history, filtering and feedback. **Low** |
| 2 | Description and §4 · Reliability, coverage and timing | Exact quotations can accompany unsupported claims. Guideline and study coverage, medical accuracy and end-to-end speed remain unestablished. **High** |
| 3 | §§2 and 8 · Accuracy review and improvement | Reviewers lack the material needed to judge answers. Feedback changes can erase judgments. No demonstrated path from a finding to a verified correction. **High** |
| 4 | §2 · Settings save defect | Saving unchanged settings twice can disable discussion posting. **Low** |
| 5 | §6 · Consultation integration | Local conversations and FHIR note export work in isolation. The target EHR is unconfigured here. **Medium to high**, depending on the target EHR |
| 6 | §§3 and 5 · Details, status and categories | Large valid attachments fail, interrupted submissions stay pending, and category selection does not focus new answers. **Low to medium** |

Each finding gives its status followed by the difficulty of the remaining work. The priorities reflect impact on the requested workflows. **Low** means a localized change or setup step, **medium** crosses components or stored state, and **high** involves substantive evidence review, model behavior or external integration. **None** means no implementation gap found for that requirement. Where a requirement combines features, the findings separate them.

## Description · Medical question answering system

[professor.txt lines 5–11](professor.txt#L5) · **Partially demonstrated** · **High**

- **NLP and machine learning for both audiences work.** A locally built geometry index, the real embedding model and a simulated Groq completion produced a cited response for a patient and a doctor. The doctor needed a direct URL. The forum and shared consultation thread provide the knowledge-sharing paths described in §§6–7. The system supports educational lookup and explicitly declines personal diagnosis and treatment decisions. See `backend/rag_core/index.py:26-32,404-429`, `backend/rag_core/answer.py:11-19,144-175,205-212` and `frontend/rag_core/page.js:168-172`.
- **Accuracy and timeliness remain unmeasured here.** The supplied review has 14 retrieval cases, eight development and six holdout. Its seven in-scope cases have positive topic matches. It contains no scored generated answers or response times. A previous project note records one successful live cited answer after a rejected response (`.coord/BOARD.md:14`). That example and the 20-second provider timeout cannot establish typical performance. See `rag_review/retrieval_review.json:2-11,253-260,408-414` and `backend/rag_core/answer.py:60-68`.
- **What remains.** Resolve §§3–4, then have qualified reviewers assess representative answers and citations against the supplied literature. Measure elapsed time from submission to visible result for both roles, including failed and unanswered requests. Report the sample, coverage and timings. The brief specifies no numeric threshold.

## 1. User Registration & Authentication

### 1a. Provider, patient and admin signup · [lines 15–17](professor.txt#L15)

**Implemented** · **None.** Patient and doctor signup each returned 202, produced a local verification email and led to the correct workspace after verification and login. I bootstrapped an admin with the provisioning function, issued an invitation through the dashboard and accepted its link in another browser session. Signup returned 201 and opened the admin dashboard. The server takes the role from the invitation and rejects unauthorized public admin signup with 403. The brief does not require unrestricted admin creation.

Evidence in `frontend/auth/pages.js:55-96`, `frontend/dashboard/page.js:245-256`, `backend/auth/setup.py:20-38`, `backend/auth/router.py:192-257` and `backend/tests/auth/test_auth_lifecycle.py:78-110`.

### 1b. Secure access, email verification and password reset · [line 19](professor.txt#L19)

**Implemented, external delivery unverified** · **None for the flows, low for SMTP setup.** Password hashing, expiring single-use links, login verification and server-side role/session checks are active. Tests rejected unverified login and token reuse. A browser password reset invalidated the prior session, which received 401 on reload. The suite also verified that only the replacement password worked.

The current default writes real messages to a private local outbox. For delivery to external inboxes, configure the existing SMTP transport and public link origin and verify both kinds of link in a test inbox. No replacement authentication flow is needed.

Evidence in `backend/auth/security.py:14-40,59-84`, `backend/auth/dependencies.py:21-50`, `backend/auth/router.py:81-141,260-344`, `backend/auth/mail.py:16-22,51-63,72-97` and `backend/tests/auth/test_auth_lifecycle.py:25-75`.

## 2. Admin Dashboard

### 2a. Manage users, oversee submissions and configure settings · [lines 21–25](professor.txt#L21)

| Capability | Status and evidence | Remaining work |
|---|---|---|
| Manage providers and patients | **Implemented.** Directory, invitations, labels, suspension, restoration, archive and assignment use stored accounts. Browser assignment returned 204 and enabled the consented doctor workflow. Tests denied non-admin changes and invalidated old sessions. `frontend/dashboard/page.js:108-123,198-256`, `backend/dashboard/admin.py:82-149`, `backend/tests/test_phase_two_workflows.py:14-31` | **None.** |
| Oversee questions | **Implemented.** Refresh showed both answered submissions and the failed submission. Admins see submission ID, status and time. Private text is restricted. `backend/dashboard/router.py:16-26`, `frontend/dashboard/page.js:128-131,366-369` | **None** for oversight. See 2b for correctness review. |
| Configure settings | **Broken after save.** Registration and posting switches persist and the API enforces them. With both on, saving once left both true in SQLite but displayed posting as off. Saving again without touching either switch persisted false. `frontend/dashboard/page.js:162,257-272,314-317`, `backend/dashboard/admin.py:152-163`, `backend/auth/router.py:200-212`, `backend/forum/router.py:36-46` | **Low.** Map both returned fields on save exactly as on load. The save handler copies only `registration_open` to its UI property and loses `forumPosting`. Verify two unchanged saves and reload. |

### 2b. Engagement, answer accuracy and usage patterns · [line 27](professor.txt#L27)

**Engagement and usage implemented** · **None.** The 30-day query counts distinct submitters, questions, answered items and feedback, with daily breakdowns by role, category and status. The dashboard aggregates those rows into role and category totals. Two synthetic authors produced two questions, one per role and category, and a 2/2 answer rate before the failure test. See `backend/dashboard/admin.py:166-207` and `frontend/dashboard/page.js:138-152`.

**Answer accuracy partial and fragile** · **High.** The dashboard divides Correct by Correct plus Incorrect for surviving feedback on questions created in the last 30 days. Unreviewed, follow-up and feedback-free answers are excluded. A question from 31 days ago reviewed today appeared in the queue but stayed outside this calculation.

- The browser showed **100%, 1 correct of 1 reviewed** after an admin selected Correct from metadata alone. The queue supplies IDs, time, category, rating, concern and source titles. It omits the question, answer and supporting passages. The percentage describes a selected sample with no demonstrated basis for the label.
- With three answers held fixed, a separate API probe started at **1/2**. Clearing and re-raising a concern erased the Correct assessment, giving **0/1**. Deleting the other feedback erased Incorrect, giving **0/0** and “Not measured”. A stale assessment also applied to replacement feedback for the same answer.
- The separate evaluation page reads a supplied summary. The checkout contains no summary, and the browser showed “Not run”. A disposable file asserting 100% accuracy and 2 ms passed schema validation with no usable index. No evaluation ran or verified the digest.

**What remains.** Base accuracy on a defined reviewed sample. Give authorized reviewers de-identified evidence or import matched independent judgments. Keep assessments linked to the reviewed answer independently of mutable ratings, reject stale writes, and identify the sample and period shown. The existing summary reader can display externally measured results.

Evidence in `backend/dashboard/admin.py:179-207,215-241`, `backend/models.py:133-145`, `backend/rag_core/router.py:207-233`, `frontend/dashboard/page.js:141,151,165-170,274-284`, `backend/eval/results_reader.py:9-31`, `shared/python/schemas.py:276-289` and `frontend/eval/page.js:11-14,21-31,45-53`.

## 3. Question Submission and Management

### 3a. Intuitive submission with relevant details · [lines 29–33](professor.txt#L29)

**Partial, doctor navigation broken** · **Low for navigation and input limits.** The composer accepts free text, category and optional patient body-map data. Both roles submitted successfully through the same API. Only region labels from the map influence local search. Pain type, severity and duration stay out of generation. See `frontend/rag_core/page.js:179-201,296-323` and `backend/rag_core/router.py:71-116`.

- **Doctor access.** At desktop and 390 px, navigation offered only Triage queue, Patient threads and Community. Directly opening `/doctor/questions` allowed submission, history and feedback. The migration assigns the icon `spark`. The icon exists, but the allowlist drops the entire item before rendering either menu. Allow that icon or use an accepted one and verify the route through both menus. See `backend/alembic/versions/0003_phase_two.py:67-70`, `frontend/components/icons.js:21`, `frontend/components/navigation.js:10-14,23,33-52`, `frontend/components/shell.js:17-25` and `frontend/src/app.js:17-20,99-110`.
- **Accepted details can fail later.** Browser storage and the API contract accept up to 256 distinct regions. Retrieval accepts 24. Using real catalog entries and a short question, 24 reached a normal 201 abstention. With 25, frontend parsing succeeded, but the server saved a failed question and returned 422 blaming question length. Align the accepted limits and identify excessive region count before submission. See `frontend/body_map/storage.js:39-60`, `shared/python/schemas.py:140-157`, `backend/rag_core/index.py:33-36,385-389` and `backend/rag_core/router.py:108-110,133-137`.

### 3b. Track submissions and status · [line 35](professor.txt#L35)

**Implemented for normal outcomes, incomplete after interruption** · **Medium.** The server commits Pending before retrieval. Author-only history shows Answered, Abstained and Failed, with answers, sources or reasons. A simulated provider failure returned 502 and reappeared under Failed after reload. Doctor history excluded the patient's questions.

A disposable worker terminated during generation left its submission Pending after a fresh process opened the database and completed two further requests. Only the original request normally finalizes that row. Reconcile abandoned submissions to a truthful terminal state once inactivity is established, without resending them. Restore doctor navigation as in 3a.

Evidence in `backend/rag_core/router.py:96-168`, `backend/models.py:61-74`, `frontend/rag_core/page.js:209-232,317-329,371-385` and `backend/tests/rag_core/test_questions.py:56-92,104-134`.

## 4. NLP-Based Answer Generation

### 4a. Analyze questions and retrieve accurate information from literature, guidelines and clinical studies · [lines 37–41](professor.txt#L37)

**Real retrieval, partial source coverage** · **High.** The local BGE encoder ranks distinct passages by vector similarity and retains up to three above the configured cutoff. Missing calibration or insufficient evidence leads to abstention. A new one-passage index exercised the real builder, encoder and retrieval path. The regression suite verified zero generator calls without evidence and one on a supported request.

The tracked inventory has **1,166 documents** with 1,016 MedlinePlus and 150 FDA-prefixed filenames. The repository describes health-topic summaries and DailyMed drug labels. It reports 10,690 passages. I did not open the owner's index. The inventory and retrieval review do not establish dedicated guideline or primary clinical-study coverage. A topic match alone cannot establish answer accuracy.

**What remains.** Identify which supplied documents actually cover guidelines and clinical studies, have the owner supply missing material, index it and verify representative questions against those sources. The brief sets no minimum document count.

Evidence in `README.md:155-164`, `.coord/BOARD.md:12-14`, `rag_review/retrieval_review.json:2-17,408-414`, `backend/rag_core/index.py:275-311,355-379,404-429` and `backend/tests/rag_core/test_questions.py:56-86`. Inventory counted with `git ls-files kb/documents` by filename prefix.

### 4b. Contextual explanations and references · [line 43](professor.txt#L43)

**References implemented, support for explanations incomplete** · **High for reliability, low for lost excerpts.** The Groq adapter requests one to three short claims with source IDs and complete quotations. Live-mode cards and saved history rendered numbered links and excerpts from the test source. The prompt permits short assertions without explaining why they answer the question.

Two synthetic probes exposed distinct problems.

1. The adapter accepted a claim that a box was red and very heavy alongside the exact quotation “The box is blue.” The route validator separately accepted a false arithmetic claim with a genuine contradictory quotation. It rejected a fabricated excerpt. Source identity and excerpt matching work, but neither check establishes meaning.
2. Two claims quoting different sentences of one passage both displayed `[1]`. Only the first sentence survived in the source record, and route validation passed.

**What remains.** Preserve the evidence for each claim, ask for an explanation where supported and constrain or withhold unsupported statements. Test contradictory and unrelated claims, repeated sources and representative medical explanations with qualified review. These probes demonstrate validation limits. They provide no estimate of how often a live model makes such mistakes.

Evidence in `backend/rag_core/answer.py:14-19,111-141,144-196`, `backend/rag_core/router.py:116-132` and `frontend/rag_core/page.js:44-67,213-228`.

## 5. Customization and Filtering Options

### 5a. Customize information and filter responses by category · [lines 45–49](professor.txt#L45)

**Saved-response filtering implemented, new-answer customization partial** · **Medium.** Symptoms, Treatments, Drug interactions and Preventive care are available. Selecting Treatments hid a saved Symptoms answer. The selected category also changes suggestions. A controlled probe sent identical text under Symptoms and Treatments. The stored categories differed, while both retrieval and generation received identical inputs. The category cannot focus a new answer by itself.

**What remains.** Use the chosen category to prioritize relevant evidence or focus the answer while preserving the question text. Verify that a category change influences an ambiguous request. No new saved-history filter is needed.

Evidence in `shared/python/schemas.py:45-49`, `frontend/rag_core/page.js:10-34,182-185,209-232,258,317`, `backend/rag_core/router.py:96-116` and `backend/rag_core/answer.py:144-158`.

### 5b. Related questions based on interests and past queries · [line 51](professor.txt#L51)

**Implemented** · **None beyond doctor access in 3a.** The selected category and shared words rank up to three distinct prior questions from the signed-in author's history. A fixed category starter covers empty matches. In Chromium a related draft surfaced a previous polygon question. Selecting it populated an editable field with permission unchecked. A just-submitted question can recur when the draft clears. This is history-based suggestion, with no requirement for newly generated questions.

Evidence in `frontend/rag_core/page.js:16-35,138-150,248-270,371-380` and `backend/rag_core/router.py:164-168`.

## 6. Integration with Clinical Workflows

### 6a. Access answers during consultations with an existing EHR · [lines 53–57](professor.txt#L53)

**Partial integration** · **Medium to high.** The assigned doctor saw the shared patient question and answer in MedAssist. Revoking conversation sharing removed the thread on reload. The patient selector comes from MedAssist's queue and assignments. Answers are read from its database, with a “Reference attached” indicator. The EHR lookup verifies and returns a mapped patient ID. There is no incoming EHR chart context that selects the corresponding answer view. The local environment had no FHIR endpoint or patient mapping configured.

**What remains.** Connect the intended EHR and verify that clinicians can reach the matching patient's authorized answers during the actual consultation. If they start in the EHR, provide a patient-context link or equivalent supported handoff. No particular EHR vendor or launch protocol is specified.

Evidence in `frontend/patient_memory/page.js:63-91,140-188`, `backend/patient_memory/router.py:19-35,43-99`, `backend/security/access.py:31-45`, `backend/rag_core/router.py:87-99` and `backend/ehr/fhir.py:19-29,62-70`.

### 6b. Document insights in patient records for future reference · [line 59](professor.txt#L59)

**Implemented for compatible FHIR R4 charts, target verification outstanding** · **Low for configuration if compatible, high if the target needs a different write path.** Notes persist locally under the patient and doctor, optionally linked to a shared answer. Without a mapping the browser showed “No linked FHIR chart”. Saving locally alone does not write to the EHR.

With a mapped synthetic chart, I saved a linked note, reloaded, verified the chart and confirmed export. The real adapter sent only clinician text in a conditional `DocumentReference` create. A simulated wrong-patient read-back returned 502 and left delivery unconfirmed. Retry reused the same document, the test endpoint counted one unique record and the confirmed ID survived reload. Revoking note consent returned 404 while the conversation remained accessible.

**What remains.** Configure the target server, permissions and patient mapping. Reopen a synthetic patient record in that EHR and verify the note is available for future use. No missing local note editor or generic export implementation was found.

Evidence in `frontend/patient_memory/notes.js:20-52,59-71,90-110`, `backend/patient_memory/notes.py:45-90,93-142`, `backend/ehr/fhir.py:32-98` and `backend/tests/test_phase_two_workflows.py:34-81`.

## 7. Discussion Forum

### 7a. Discuss questions, share insights and collaborate · [lines 61–65](professor.txt#L61)

**Implemented** · **None.** In separate browser sessions a patient published a topic and a doctor replied. The patient saw the reply after reload. The API suite also covered search, author editing and deletion, and denied changes by another member. The live forum stores discussions in the database.

Evidence in `frontend/forum/page.js:99-125,196-205,221-233`, `backend/forum/router.py:93-146,149-235` and `backend/tests/forum/test_forum.py:16-40`.

### 7b. Admin moderation · [line 67](professor.txt#L67)

**Implemented** · **None for moderation.** An admin hid the doctor's reply. Reloading as the patient returned no visible copy until the admin restored it. Tests verified report resolution, direct access denial for hidden topics, continued moderator access and restoration. With posting disabled, members could still read but could no longer report, edit or delete. Admin moderation still worked. This makes the unintended switch change in §2a more consequential.

Evidence in `frontend/forum/page.js:152-161,206-220`, `backend/forum/router.py:44-65,169-182,222-246,260-340` and `backend/tests/forum/test_forum.py:43-79`.

## 8. Feedback Mechanism

### 8a. User feedback on accuracy and usefulness · [lines 69–73](professor.txt#L69)

**Implemented** · **None beyond doctor access in 3a.** The patient marked one answer Helpful and independently flagged an accuracy concern. Both remained selected after refresh. The doctor marked a private answer Not helpful from history and saw that selection after reload. Users can change or clear feedback. A different author's request returned 404. Accuracy feedback takes the form of a concern flag. Use of the feedback for improvement is assessed below.

Evidence in `frontend/rag_core/page.js:79-91,275-285,335-369`, `backend/rag_core/router.py:59-68,171-233` and `backend/tests/rag_core/test_questions.py:88-99`.

### 8b. Admin use of feedback to enhance the knowledge base and answer generation · [line 75](professor.txt#L75)

**Partial** · **Medium for manual follow-through, high with the accuracy work in §2b.** Counts by category and cited source identify potential trouble spots. The browser showed the correct source title for the flagged answer. Admins can mark Correct, Incorrect or Needs follow-up. The API returns only the first 200 rows, concerns first, with no next page. A probe with 200 newer concerns displaced an older concern and every unflagged item.

The review action saves a label, timestamp and audit entry. It provides no way to examine the disputed claim in context, identify a specific source passage from the review, or associate a correction and its outcome with the finding. The owner can rebuild the index separately. No demonstrated workflow carries a review through to a knowledge-base or generation improvement.

**What remains.** Make older feedback reachable. Provide a privacy-preserving handoff of reviewed examples to the maintainer, identify the implicated passage or generation behavior, record the chosen revision and check the same case afterward. A manual process can satisfy the brief. Automatic retraining and direct admin editing of private conversations are unnecessary.

Evidence in `backend/dashboard/admin.py:184-207,211-241`, `frontend/dashboard/page.js:148-152,165-170,274-284`, `frontend/api/client.js:226-227`, `backend/rag_core/index.py:275-311` and `backend/rag_core/answer.py:11-19,144-162`.

## Verification and mock boundaries

- **Checkout and checks.** Ruff and frontend lint passed. All 61 backend tests and 16 Node tests passed. Vite built with demo data enabled and disabled into temporary directories. A migrated disposable SQLite API returned ready. The suite emitted a TestClient deprecation warning and Vite reported a large Three.js chunk. Neither affected the observed results.
- **Browser and API.** Chromium exercised the live-mode build against FastAPI, SQLite, local email, a fresh nonmedical index and the real cached encoder. Only the model completion and remote FHIR endpoint were simulated in that browser flow. Additional disposable probes isolated validator, category, interruption, permission and review behavior. The owner's database and index were left untouched. No live Groq request, external SMTP delivery or institutional EHR transaction was made.
- **Fictional mode.** The explicit demo flag enables fictional sessions, sample answers, pending-only submissions, session feedback, example analytics and settings, forum state and a sample patient chart with draft notes. These branches were excluded from implementation credit. See `frontend/config.js:1`, `frontend/auth/pages.js:77-87`, `frontend/rag_core/page.js:117-122,275-284,303-309`, `frontend/dashboard/page.js:154-162,260-265,342-351`, `frontend/forum/page.js:60-101` and `frontend/patient_memory/page.js:75-78,108-119`.
