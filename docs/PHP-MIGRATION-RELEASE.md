# MedAssist PHP release and recovery

This procedure follows [MIGRATION.md](../MIGRATION.md). PHP owns the public contract, data, mail and FHIR operations. The legacy runtime remains available through verification and rollback. Use the separate [host configuration](../deploy/README.md) for deployment paths and accounts.

```mermaid
flowchart LR
    Browser["Existing HTML, CSS and JavaScript"] -->|Public JSON and bearer session| PHP["Symfony controllers and domain services"]
    PHP -->|Doctrine DBAL and migrations| SQLite["SQLite"]
    PHP --> Mail["Private outbox or SMTP"]
    PHP -->|Confirmed clinician document| FHIR["Configured FHIR R4 chart"]
    PHP -->|Authenticated loopback call| AI["Private Python worker"]
    AI --> Evidence["Local encoder, index and reviewed summary"]
    AI -->|Approved question and bounded evidence| Groq["Groq Adapter"]
```

The browser keeps one [public API contract](../contracts/public.openapi.json) and one JavaScript client. The author owns question history and feedback. Current assignment and conversation consent govern clinical reads. Profile consent controls the name projection. Separate note consent and note ownership govern edits and export. An export records the confirmed chart before dispatch and checks the remote identifier, linked patient and exact clinician attachment on read-back.

## Prepare a candidate

1. Rehearse on a populated disposable SQLite copy. For the actual change, drain requests and stop the legacy API, CLI jobs and any other SQLite writers. Resolve the effective `DATABASE_URL` to an absolute path. Non-SQLite stores require their own transfer plan.
2. With the legacy virtual environment and PHP dependencies available, make a verified backup and candidate. Choose two unused private paths. This command preserves the source database, captures WAL state via the SQLite backup API, restores to the candidate, runs the remaining legacy Alembic steps and adopts it in Doctrine.

   ```bash
   PYTHONPATH=. .venv/bin/python deploy/sqlite_handoff.py \
     /absolute/path/legacy.db /private/backups/pre-php.db /private/medassist/candidate.db
   ```

3. Verify the effective PHP configuration points at the candidate, the previous JWT secret is intact, and the FHIR crosswalk is frozen while exports are unresolved. Use a new cache directory per release or clear the isolated PHP cache before serving. Keep the original mailbox when existing links need to be recovered. Preserve the configured origin of outstanding email links.
4. Start the private worker separately and verify its authenticated status endpoint with the service secret. Start PHP alone on the public origin. Check `/health` and `/ready`. Smoke-test verified sign-in, role navigation, pending and saved history, consent and consultation access, forum and admin operations before admitting writes.
5. Existing locked notes with an unconfirmed legacy export and no recorded chart require operator reconciliation against the original EHR. Match the existing conditional identifier and verify the intended chart and attachment before resolving that state. New locks carry a persistent chart binding.

## Restore or roll back

- **Before admitting writes**, stop the candidate and reselect the preserved pre-switch database and legacy runtime. Use the verified backup if the original store is unavailable.
- **After admitting writes**, drain and preserve the candidate and back it up again. Verify that the old runtime can open the migrated store, passes its legacy readiness probe and reads the post-switch records and sessions. Retain the additive chart bindings in that store. Resolve any unresolved external effects before deciding which runtime can resume writes.
- A fresh Doctrine database has no Alembic ledger. Use the previous compatible PHP release for that store. For an adopted store, preserve the legacy revision row and the [legacy runtime](../deploy/LEGACY.md) until rollback is validated.

## Reproduce the release checks

```bash
composer install --working-dir=web
composer validate --strict --working-dir=web
composer check-platform-reqs --working-dir=web
composer audit --locked --working-dir=web
(cd web && vendor/bin/phpunit)
.venv/bin/python -m pip install -r tests/parity/requirements.txt
PYTHONPATH=. .venv/bin/python tests/parity/storage.py
.venv/bin/python tests/parity/run_local.py
```

The comparison launches isolated public stacks and the real private HTTP worker with synthetic evidence and a fake provider. It validates JSON against the frozen public contract, exercises every operation, then stops PHP and verifies that the legacy runtime can read PHP-authored history with the PHP-issued session. PHP returns the stored abstention reason immediately. The legacy immediate response omitted that reason, and saved history agrees.

The [coordination board](../.coord/BOARD.md) and [browser evidence](../tests/browser/README.md) record observed results and any remaining gates. Owner-corpus quality, live provider latency, institutional chart permissions and external SMTP delivery require separate evidence.

## Local release evidence

- Across 88 scenarios, the legacy and PHP stacks accepted the same workflows and denials on all 54 operations. The verification also checked concurrent history during inference, one dispatch per request ID, recovery cooldown, last-admin races, exact Python audit digests, and a legacy verification challenge redeemed after adoption. The rollback runtime read post-PHP history using a PHP-issued bearer.
- PHPUnit passed 32 tests and 254 assertions, including loopback FHIR conditional delivery, wrong-patient read-back, note locking and same-document retry. The private Python suite passed 17 tests in a clean environment. The legacy backend passed 65 tests, the frontend passed 16 Node tests, and both Vite builds passed with the existing chunk-size warning.
- Composer strict validation, clean locked production install, platform checks and audit passed. Apache served the live SPA and the public PHP-FPM API in one origin. A private worker in a separate mount and PID namespace could neither see the disposable application database nor load the PHP settings file.
- On the 8 GB development laptop, the disposable service startup probes took about 0.69 s for legacy, 0.16 s for the PHP development API and 0.37 s for the private worker. The isolated real encoder and one synthetic passage took 477 ms for the first answer and 8 ms for each of two warm answers with a fake provider. The worker reached about 288 MiB peak RSS, and the FPM master and three workers sampled about 152 MiB RSS combined. The legacy fake-evidence browser fixture reached about 163 MiB peak RSS. These are host-process observations with different evidence workloads. The live provider and owner index were outside the benchmark.
- Terra verified all 17 audited routes at desktop and 320 px and exercised account verification and reset, both question roles, map attachment, clinical notes, community moderation, directory, settings and feedback review. The apparent narrow SVG tap failure was traced to the harness locator and the target opened on a real touch event.
