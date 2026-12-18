# MedAssist

MedAssist is a PHP web application for exploring health topics through cited educational answers and managing what a patient shares with an assigned clinician. It provides separate workspaces for patients, doctors, and administrators.

MedAssist is intended for education and demonstration. Use fictional, non-identifying data. For personal medical decisions, consult a qualified clinician. In an emergency, contact local emergency services.

![MedAssist home page with the interactive anatomy illustration](docs/screenshots/medassist-landing.webp)

## What you can do

- **Patients** can explore an interactive 3D body map with a keyboard-accessible 2D view, attach region context to a question draft, browse and rate past answers, and manage sharing permissions.
- **Doctors** can ask their own educational questions and review patient threads when assignment and patient consent permit. Separate consent controls consultation notes. An optional FHIR R4 integration supports explicit export of clinician-written notes to a linked chart.
- **Administrators** can manage invitations, users, and doctor assignments, set registration and posting policies, moderate community discussions, and review question activity without seeing private question text.
- **Patients and doctors** can participate in moderated community discussions and inspect source excerpts alongside supported answers.

| Patient body map | Cited answer |
| --- | --- |
| ![Patient workspace showing the selectable 3D body map](docs/screenshots/patient-body-map.webp) | ![Patient question workspace showing a sample answer and its source list](docs/screenshots/patient-cited-answer.webp) |

The patient screenshots show the running application with its built-in fictional demo data.

## Architecture

The browser views use HTML, CSS, and JavaScript modules, with Vite for development and static builds. Symfony 7.4 on PHP 8.5 serves the [public JSON API](contracts/public.openapi.json), enforces roles and consent, and owns SQLite through Doctrine DBAL and Doctrine Migrations.

A private Python service searches an operator-provided evidence index. With explicit permission and sufficient local evidence, it makes at most one Groq request using `openai/gpt-oss-120b` and checks returned citations against the retrieved passages. Groq receives the non-identifying educational question, its category, and a bounded set of excerpts. Account data, conversation history, consultation notes, and the body map stay out of provider requests. Insufficient evidence returns an abstention. Citations document the evidence used for an answer. Clinical accuracy remains unmeasured without an operator-reviewed evaluation. [Evidence and worker setup](ai/README.md)

## Run locally

Use a Linux or macOS shell, PHP 8.5 with PDO SQLite, cURL, mbstring and Argon2id support, Composer 2, Python 3.12 with `venv`, and Node.js 22 with npm. The PHP development dependencies also require the XML extensions used by PHPUnit.

### Install and configure

```sh
git clone https://github.com/mostafatubar1/MedAssist.git
cd MedAssist
composer install --working-dir=web
python3.12 -m venv .venv-ai
.venv-ai/bin/python -m pip install -r ai/requirements.txt
npm --prefix frontend ci
(umask 077 && cp -i .env.example .env)
```

Generate two values with `openssl rand -hex 32`. Set the first as `JWT_SECRET` and the second as `AI_SERVICE_TOKEN` in the root `.env`. The launcher reads that file and lets environment variables override it. The default SQLite database is `medassist.db` at the repository root.

Initialize a fresh database and start the PHP API from the repository root.

```sh
.venv-ai/bin/python deploy/medassist console medassist:database fresh
.venv-ai/bin/python deploy/medassist php
```

From a second terminal, check readiness and start the frontend.

```sh
curl -fsS http://127.0.0.1:8000/ready
npm --prefix frontend run dev -- --host 127.0.0.1
```

Open <http://localhost:5173>. Vite forwards API calls to PHP on port 8000. The [deployment guide](deploy/README.md) covers HTTPS, database upgrades and hosting the built frontend.

### Accounts and answers

Register a patient or doctor from the sign-up page. In the default local mail mode, open the matching `.eml` file in `var/auth-mailbox` and follow the verification link. Password reset uses the same outbox. To bootstrap the first administrator, run the interactive command below. Further administrators join by invitation.

```sh
.venv-ai/bin/python deploy/medassist console medassist:admin:create admin@example.com
```

Account, community and workspace features run with the PHP API alone. For educational answers, [prepare the local evidence index and configure Groq](ai/README.md), then start the worker in a third terminal.

```sh
.venv-ai/bin/python deploy/medassist ai
```

The worker listens on `127.0.0.1:8010`. [`.env.example`](.env.example) lists the SMTP, FHIR, and worker settings.

### Try demo mode

After installing frontend dependencies, run the command below and choose a demo role on the sign-in page. Demo mode is visibly labeled and runs with fictional records without PHP, Python, or a Groq key.

```sh
VITE_ENABLE_DEMO_DATA=true npm --prefix frontend run dev -- --host 127.0.0.1
```

## Development

```sh
(cd web && vendor/bin/phpunit)
.venv-ai/bin/python -m pip install -r ai/requirements-dev.txt
.venv-ai/bin/python -m pytest -q ai/tests
npm --prefix frontend run lint
npm --prefix frontend test
VITE_API_BASE_URL=/ npm --prefix frontend run build
```

See the [integration checks](tests/parity/README.md) for database adoption and API compatibility, and the [browser smoke test](tests/browser/README.md) for the patient question workflow.

## Credits

MedAssist was developed by Mostafa Wael, Ziyad Mohamed, Adham Ahmed, Omar Yassen, and Noureldin Ahmed. [Third-party notices](frontend/THIRD_PARTY_NOTICES.md) cover the anatomy model, artwork, and frontend components.
