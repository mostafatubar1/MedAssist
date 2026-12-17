def test_health_and_swagger_contract_available(client):
    assert client.get("/health").json() == {"status": "ok"}
    assert client.get("/ready").json() == {"status": "ready"}
    openapi = client.get("/openapi.json")
    assert openapi.status_code == 200
    assert "/api/auth/login" in openapi.json()["paths"]
    assert "/api/rag/questions" in openapi.json()["paths"]


def test_openapi_uses_bearer_on_questions_feedback_and_review(client):
    paths = client.get("/openapi.json").json()["paths"]
    expected = {
        "/api/auth/me": {"get"},
        "/api/rag/questions": {"get", "post"},
        "/api/rag/answers/{answer_id}/feedback": {"get", "post", "put", "delete"},
        "/api/body-map/pain-reports": {"post"},
        "/api/security/consents": {"get", "put"},
        "/api/dashboard/queue": {"get"},
        "/api/patient-memory/{patient_id}": {"get"},
        "/api/eval/status": {"get"},
    }
    for path, methods in expected.items():
        assert methods == set(paths[path])
        for method in methods:
            assert {"HTTPBearer": []} in paths[path][method]["security"]
