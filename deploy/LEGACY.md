# Legacy FastAPI rollback runtime

These are the preserved legacy setup instructions. The legacy Compose file retains its PostgreSQL topology and volumes. For SQLite release and rollback steps follow the [PHP release guide](../docs/PHP-MIGRATION-RELEASE.md). Stop the PHP application before a legacy rollback runtime accepts writes.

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
