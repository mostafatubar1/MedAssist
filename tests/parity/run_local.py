"""Start isolated legacy, PHP, and private worker processes and run the parity journey."""

import hashlib
import json
import os
import re
import signal
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack, closing
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID, uuid4

import httpx
from baseline import extract_legacy_source
from compare import FIXTURE, PATHS, Journey, compare_steps


def port():
    with socket.socket() as server:
        server.bind(("127.0.0.1", 0))
        return server.getsockname()[1]


def start(stack, command, env, port_number, probe, headers=None, label=None, cwd=None):
    begin = time.monotonic()
    process = subprocess.Popen(
        command, env=env, cwd=cwd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True
    )

    def stop():
        if process.poll() is None:
            os.killpg(process.pid, signal.SIGTERM)
            process.wait(timeout=5)

    stack.callback(stop)
    deadline = time.monotonic() + 15
    with httpx.Client(timeout=1, trust_env=False) as client:
        while time.monotonic() < deadline and process.poll() is None:
            try:
                response = client.get(f"http://127.0.0.1:{port_number}{probe}", headers=headers)
                if response.status_code == 200:
                    if label:
                        print(f"{label} startup to ready: {time.monotonic() - begin:.3f} s")
                    return stop
            except httpx.RequestError:
                pass
            time.sleep(0.05)
    raise RuntimeError(f"Fixture service did not start on port {port_number}.")


def check_route_inventory(env):
    result = subprocess.check_output(["php", "web/bin/console", "debug:router", "--format=json"], env=env)
    routes = json.loads(result)
    expected = {
        (method.upper(), re.sub(r"\{[^}]+\}", "{}", path)) for path, methods in PATHS.items() for method in methods
    }
    actual = {(route["method"], re.sub(r"\{[^}]+\}", "{}", route["path"])) for route in routes.values()}
    assert len(routes) == len(actual) and actual == expected | {("GET", "/openapi.json")}


def check_concurrency(php, trace, database):
    def headers(role):
        return {"Authorization": "Bearer " + php.tokens[role]}

    duplicate = {
        "text": "What is a polygon?",
        "category": "Symptoms",
        "external_ok": True,
        "request_id": str(uuid4()),
        "body_map": {
            "created_at": datetime.now(UTC).isoformat(),
            "areas": [
                {
                    "id": "synthetic",
                    "region": "private-region-label",
                    "pain_type": "Aching",
                    "severity": 1,
                    "duration": "synthetic duration",
                },
            ],
        },
    }
    assert trace.read_text().splitlines() == ["1"], (
        "Provider count across answered, abstained, refused and duplicate flow"
    )

    def submit():
        return php.client.post("/api/rag/questions", json=duplicate, headers=headers("patient"))

    with ThreadPoolExecutor(max_workers=2) as workers:
        first = workers.submit(submit)
        deadline = time.monotonic() + 4
        while trace.read_text().splitlines() == ["1"] and time.monotonic() < deadline:
            time.sleep(0.01)
        assert trace.read_text().splitlines() == ["1", "1"]
        history = php.client.get("/api/rag/questions", headers=headers("patient"))
        assert history.status_code == 200 and history.json()[0]["question"]["status"] == "pending"
        assert not first.done()
        second = workers.submit(submit)
        assert second.result().status_code == 409 and first.result().status_code == 201
    assert trace.read_text().splitlines() == ["1", "1"]

    before = set(php.mailbox.glob("*.eml"))
    email = FIXTURE["actors"]["otherPatient"]["email"]
    with ThreadPoolExecutor(max_workers=2) as workers:
        pending = [
            workers.submit(php.client.post, "/api/auth/password-reset/request", json={"email": email}) for _ in range(2)
        ]
        results = [task.result() for task in pending]
        assert all(response.status_code == 202 for response in results) and results[0].json() == results[1].json()
    assert len(set(php.mailbox.glob("*.eml")) - before) == 1

    users = php.client.get("/api/admin/users", headers=headers("admin")).json()
    invited = next(row for row in users if row["email"] == "parity-invited@example.com")
    status = php.client.patch(
        f"/api/admin/users/{invited['id']}/status", headers=headers("admin"), json={"is_active": False}
    )
    assert status.status_code == 204
    with ThreadPoolExecutor(max_workers=2) as workers:
        pending = [
            workers.submit(
                php.client.patch,
                f"/api/admin/users/{FIXTURE['actors'][admin]['id']}/status",
                headers=headers(admin),
                json={"is_active": False},
            )
            for admin in ("admin", "otherAdmin")
        ]
        assert sorted(task.result().status_code for task in pending) == [204, 409]
    with closing(sqlite3.connect(database)) as db:
        assert db.execute("SELECT COUNT(*) FROM users WHERE role = 'admin' AND is_active = 1").fetchone() == (1,)
        previous = None
        for action, actor, target, timestamp, prev_hash, digest in db.execute(
            "SELECT action, actor_id, target_id, timestamp, prev_hash, hash FROM audit_log_entries ORDER BY timestamp, id"
        ):
            assert prev_hash == previous
            event = {
                "action": action,
                "actor_id": str(UUID(actor)),
                "target_id": str(UUID(target)) if target else None,
                "timestamp": datetime.fromisoformat(timestamp).replace(tzinfo=UTC).isoformat(),
                "prev_hash": prev_hash,
            }
            expected = hashlib.sha256(json.dumps(event, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
            assert digest == expected
            previous = digest
    print(
        "Verified concurrent history, duplicate dispatch, recovery cooldown, last-admin check, and Python audit digests."
    )


def main():
    with ExitStack() as stack:
        directory = Path(stack.enter_context(tempfile.TemporaryDirectory(prefix="medassist-parity-")))
        legacy, web = directory / "legacy", directory / "web"
        legacy_source = directory / "legacy-source"
        legacy_source.mkdir()
        extract_legacy_source(legacy_source)
        web.mkdir()
        pyroot = str(Path.cwd())
        legacy_root = str(legacy_source)
        system = {key: value for key, value in os.environ.items() if key in {"PATH", "LANG", "LC_ALL", "HOME"}}
        test_env = {
            **system,
            "PYTHONPATH": f"{legacy_root}:{pyroot}",
            "MEDASSIST_CACHE_DIR": str(web / "cache"),
        }
        fixture_script = str(Path("tests/parity/legacy_fixture.py").resolve())
        fixture = [sys.executable, fixture_script, str(legacy)]
        subprocess.run([*fixture, "build"], env=test_env, cwd=legacy_source, check=True)
        legacy_port, web_port, worker_port = [port() for _ in range(3)]
        start(stack, [*fixture, "serve", str(legacy_port)], test_env, legacy_port, "/ready", label="Legacy public API", cwd=legacy_source)
        legacy_journey = Journey(f"http://127.0.0.1:{legacy_port}", legacy / "mailbox")
        existing_link = legacy_journey.client.post(
            "/api/auth/signup",
            json={
                "email": "legacy-pending@example.com",
                "password": FIXTURE["password"],
                "role": "patient",
            },
        )
        assert existing_link.status_code == 202
        pending_token = legacy_journey.mail(set())
        with (
            closing(sqlite3.connect(legacy / "baseline.db")) as source,
            closing(sqlite3.connect(web / "baseline.db")) as target,
        ):
            source.backup(target)
        os.chmod(web / "baseline.db", 0o600)
        service_token = "synthetic-private-worker-for-http-parity"
        web_env = {
            **test_env,
            "DATABASE_URL": f"sqlite:///{web / 'baseline.db'}",
            "JWT_SECRET": "synthetic-migration-only-secret-no-production",
            "AUTH_EMAIL_MODE": "local",
            "AUTH_MAILBOX_DIR": str(web / "mailbox"),
            "AI_SERVICE_TOKEN": service_token,
            "AI_BASE_URL": f"http://127.0.0.1:{worker_port}",
            "PHP_CLI_SERVER_WORKERS": "3",
        }
        for action in ("adopt", "migrate"):
            subprocess.run(["php", "web/bin/console", "medassist:database", action], env=web_env, check=True)
        check_route_inventory(web_env)
        trace = directory / "provider-count.txt"
        worker_env = {
            **system,
            "PYTHONPATH": f"{pyroot}:tests/parity",
            "AI_SERVICE_TOKEN": service_token,
            "RAG_INDEX_PATH": str(directory / "absent.npz"),
            "RAG_MODEL_CACHE": str(directory / "encoder"),
            "AI_SUMMARY_PATH": str(directory / "absent.json"),
            "RAG_MIN_SCORE": "0",
            "PARITY_PROVIDER_TRACE": str(trace),
            "PARITY_PROVIDER_DELAY": "1",
        }
        start(
            stack,
            [
                sys.executable,
                "-m",
                "uvicorn",
                "synthetic_worker:app",
                "--host",
                "127.0.0.1",
                "--port",
                str(worker_port),
                "--no-access-log",
            ],
            worker_env,
            worker_port,
            "/internal/v1/evaluation",
            {"Authorization": f"Bearer {service_token}"},
            label="Private Python worker",
        )
        stop_web = start(
            stack,
            ["php", "-d", "log_errors=0", "-S", f"127.0.0.1:{web_port}", "web/public/index.php"],
            web_env,
            web_port,
            "/ready",
            label="PHP public API",
        )
        php_journey = Journey(f"http://127.0.0.1:{web_port}", web / "mailbox")
        before = legacy_journey.run()
        after = php_journey.run()
        compare_steps(before, after)
        check_concurrency(php_journey, trace, web / "baseline.db")
        responses = [
            php_journey.client.post(
                "/api/auth/password-reset/confirm",
                json={
                    "token": pending_token,
                    "new_password": "unused-synthetic-password",
                },
            ),
            php_journey.client.post("/api/auth/verify-email", json={"token": pending_token}),
            php_journey.client.post("/api/auth/verify-email", json={"token": pending_token}),
        ]
        assert [response.status_code for response in responses] == [400, 200, 400]
        print("Legacy verification challenge survived adoption, enforced purpose, and rejected replay.")

        with httpx.Client(trust_env=False, timeout=3) as client:
            legacy_bearer = {"Authorization": "Bearer " + legacy_journey.tokens["patient"]}
            response = client.get(f"http://127.0.0.1:{web_port}/api/auth/me", headers=legacy_bearer)
            assert response.status_code == 200 and response.json()["email"] == "patient@example.com"
            # Stop PHP writers, then point the previous runtime at the post-PHP SQLite store.
            stop_web()
            rollback_port = port()
            rollback_fixture = [sys.executable, fixture_script, str(web)]
            with ExitStack() as rollback:
                start(rollback, [*rollback_fixture, "serve", str(rollback_port)], test_env, rollback_port, "/ready", cwd=legacy_source)
                php_bearer = {"Authorization": "Bearer " + php_journey.tokens["patient"]}
                response = client.get(f"http://127.0.0.1:{rollback_port}/api/rag/questions", headers=php_bearer)
                assert response.status_code == 200 and len(response.json()) == 3
                assert response.json()[0]["answer"]["sources"][0]["chunk_id"] == "fixture-polygon"
        print("Legacy bearer accepted by PHP and legacy rollback read PHP-authored history.")


if __name__ == "__main__":
    main()
