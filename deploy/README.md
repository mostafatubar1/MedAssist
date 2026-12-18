# Host deployment

MedAssist uses Apache with PHP-FPM for the public application and a private Python worker for retrieval and generation. From the repository root, install the locked PHP dependencies and build the static frontend.

```sh
composer install --no-dev --working-dir=web
npm --prefix frontend ci
VITE_API_BASE_URL=/ VITE_ENABLE_DEMO_DATA=false npm --prefix frontend run build
python3.12 -m venv .venv-ai
.venv-ai/bin/python -m pip install -r ai/requirements.txt
```

The [Apache fragment](medassist-apache.conf) routes API requests to PHP-FPM before the frontend fallback. Set the absolute paths, TLS configuration, and service accounts for the host. The [FPM pool](medassist-fpm.conf) uses a protected socket and passes a list of application settings. Load the pool in a dedicated FPM master. From the repository root, start it with the following command.

```sh
.venv-ai/bin/python deploy/medassist fpm --nodaemonize --fpm-config /absolute/path/php-fpm.conf
```

Give the PHP account write access to the SQLite directory, PHP cache, and local mailbox. Restrict the root `.env` to the operator and PHP launcher account. Configure `AUTH_PUBLIC_ORIGIN` with the public HTTPS origin. Use `AUTH_EMAIL_MODE=smtp` and the `AUTH_SMTP_*` values in [the environment template](../.env.example) for external account email.

Configure the [evidence worker](../ai/README.md) as a separate service. In its service manager, use the repository root as the working directory, run `.venv-ai/bin/python -m ai`, and pass only `AI_SERVICE_TOKEN`, `GROQ_API_KEY`, and the configured `RAG_*` and `AI_SUMMARY_PATH` settings. Keep port 8010 on loopback. Give its account read access to the model, index, and reviewed summary, and restrict the PHP settings file and SQLite database to the PHP service and operator. Configure the public server to keep request paths and bodies with sensitive data out of logs.

## Database changes

Run `medassist:database fresh` through the launcher for a new SQLite database. For an existing Doctrine-managed database, stop writes, back up the SQLite store using the SQLite backup API, apply `medassist:database migrate`, then check `/health` and `/ready` before accepting traffic. Test updates against a disposable copy of a populated database first.

For an older FastAPI SQLite installation, use the [database handoff procedure at the last compatible revision](https://github.com/mostafatubar1/MedAssist/blob/f389eb00de3c7782021648d67896122aea490a82/docs/PHP-MIGRATION-RELEASE.md) to create and verify a migrated candidate on a separate path. Preserve the original database and JWT secret. Legacy PostgreSQL deployments require a separate data transfer.

## Optional FHIR R4 export

Set `FHIR_BASE_URL` to your trusted HTTPS endpoint and configure `FHIR_BEARER_TOKEN` if required. The endpoint must support reading `Patient` and `DocumentReference` resources and conditional creation of a `DocumentReference` by identifier.

Set `FHIR_PATIENT_MAP` to a JSON object mapping local patient profile IDs to verified remote FHIR patient IDs. In the assigned clinician's patient record, verify the chart and explicitly send a saved note. Only the clinician's note text is attached. MedAssist confirms delivery after reading back the document and matching the chart, identifier, and text. Use synthetic records when testing the integration.
