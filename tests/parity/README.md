# API and storage compatibility

Run from the repository root after installing the PHP dependencies. The checks use disposable SQLite files, synthetic records, and a fake Groq provider.

```sh
python3.12 -m venv .venv-parity
.venv-parity/bin/python -m pip install -r tests/parity/requirements.txt
PYTHONPATH=. .venv-parity/bin/python tests/parity/storage.py
.venv-parity/bin/python tests/parity/run_local.py
```

The storage suite checks fresh migrations, existing data adoption, and rejection of divergent schemas. The HTTP suite checks the public OpenAPI contract, role and ownership boundaries, consent, and compatibility with records written before the PHP release. Both recover the legacy fixture from commit `f389eb0` using Git. Run them in a full clone or fetch that commit before testing.
