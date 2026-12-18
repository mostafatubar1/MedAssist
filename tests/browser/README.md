# Browser smoke test

Run the [local setup](../../README.md#run-locally) in a disposable checkout with a fresh SQLite database, local email, and live-mode Vite on port 5173. Leave the ordinary AI worker stopped. Start the synthetic worker in its place from the repository root.

```sh
AI_SERVICE_TOKEN="$(.venv-ai/bin/python -c 'from dotenv import dotenv_values; print(dotenv_values(".env")["AI_SERVICE_TOKEN"])')" \
  .venv-ai/bin/python -m uvicorn tests.parity.synthetic_worker:app --host 127.0.0.1 --port 8010 --no-access-log
```

Then install Playwright and run the test from another terminal.

```sh
.venv-ai/bin/python -m pip install playwright
.venv-ai/bin/python -m playwright install chromium
.venv-ai/bin/python tests/browser/patient_questions.py
```

Set `CHROMIUM_EXECUTABLE` to use an installed Chromium and skip the download. The smoke test registers a synthetic patient, verifies the account through the local outbox, and signs in. It checks canceling provider consent, keyboard body-map selection, draft preservation, a cited synthetic answer, feedback, and history after reload. The test writes the synthetic account and submissions to the disposable database.
