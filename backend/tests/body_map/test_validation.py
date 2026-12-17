from uuid import uuid4

from backend.tests.conftest import register_verified


def auth(token):
    return {"Authorization": f"Bearer {token}"}


def register(client):
    response = register_verified(client, {
        "email": "map-patient@example.com",
        "password": "a sufficiently long password",
        "role": "patient",
    })
    return response.json()


def test_valid_legacy_report_stays_reserved_and_unavailable(client):
    patient = register(client)
    response = client.post("/api/body-map/pain-reports", headers=auth(patient["access_token"]), json={
        "patient_id": str(uuid4()),
        "body_region": "Left knee",
        "pain_type": "Aching",
        "severity": 5,
        "duration": "2 days",
    })
    assert response.status_code == 501
    assert response.json()["detail"] == "Pain report delivery is unavailable."


def test_legacy_report_rejects_invalid_severity_before_reserved_response(client):
    patient = register(client)
    payload = {
        "patient_id": str(uuid4()),
        "body_region": "Left knee",
        "pain_type": "Aching",
        "severity": 5,
        "duration": "2 days",
    }
    for invalid in (0, 11, 5.5, "5"):
        response = client.post("/api/body-map/pain-reports", headers=auth(patient["access_token"]), json={**payload, "severity": invalid})
        assert response.status_code == 422
