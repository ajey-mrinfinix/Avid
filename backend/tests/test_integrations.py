from pathlib import Path
from sys import platform

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

TOKEN = "local-test-key"
ADMIN = {"X-API-Key": TOKEN, "X-Avid-Admin": "desktop-capability"}
ORIGIN = "chrome-extension://" + "a" * 32
CLIENT_HEADERS = {"Origin": ORIGIN, "X-API-Key": TOKEN}


def managed(tmp_path: Path) -> TestClient:
    settings = Settings(_env_file=None, database_path=tmp_path / "test.sqlite", api_token=TOKEN,
                        integration_admin_token="desktop-capability", languagetool_enabled=False, symspell_enabled=False)
    return TestClient(create_app(settings), base_url="http://localhost")


def test_managed_style_warms_before_health(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    checked: list[str] = []

    class StartupStyle:
        def __init__(self, _model: str) -> None:
            pass

        def check(self, text: str) -> None:
            checked.append(text)

    monkeypatch.setattr("app.main.Style", StartupStyle)
    settings = Settings(_env_file=None, database_path=tmp_path / "startup.sqlite", api_token=TOKEN,
                        integration_admin_token="desktop-capability", languagetool_enabled=False,
                        symspell_enabled=False, style_enabled=True)
    with TestClient(create_app(settings), base_url="http://localhost") as client:
        assert checked == ["This is a local startup check."]
        assert client.get("/health").json()["status"] == "ok"
        assert checked == ["This is a local startup check."]


def test_pairing_requires_desktop_approval_expires_and_is_single_use(tmp_path: Path) -> None:
    with managed(tmp_path) as client:
        assert client.post("/integrations/pair/start", headers={"X-API-Key": TOKEN}).status_code == 403
        now = [1234.0]
        client.app.state.integrations.clock = lambda: now[0]
        first = client.post("/integrations/pair/start", headers=ADMIN).json()
        assert first["expires_at"] == 1354
        now[0] = 1354
        confirm = "/integrations/pair/confirm"
        assert client.post(confirm, headers={"Origin": ORIGIN}, json={"code": first["code"]}).status_code == 400
        assert client.get("/integrations/status", headers=CLIENT_HEADERS).status_code == 403
        code = client.post("/integrations/pair/start", headers=ADMIN).json()["code"]
        assert client.post(confirm, headers={"Origin": "https://ordinary.invalid"}, json={"code": code}).status_code == 403
        paired = client.post(confirm, headers={"Origin": ORIGIN}, json={"code": code})
        assert paired.json() == {"token": TOKEN}
        assert paired.headers["Cache-Control"] == "no-store"
        assert client.post(confirm, headers={"Origin": ORIGIN}, json={"code": code}).status_code == 400
        assert client.post("/integrations/heartbeat", headers=CLIENT_HEADERS, json={
            "integration": "browser", "version": "0.6.0", "browser": "Chrome",
        }).json()["clients"][ORIGIN]["last_seen"] == now[0]
        assert client.put("/integrations/status", headers=ADMIN, json={"remove_origin": ORIGIN}).status_code == 200
        assert client.post("/check", headers=CLIENT_HEADERS, json={"text": "test"}).status_code == 403


def test_token_and_site_rules_persist_across_restart(tmp_path: Path) -> None:
    with managed(tmp_path) as client:
        assert client.get("/health").status_code == 200
        assert client.get("/dictionary").status_code == 401
        assert client.get("/dictionary", headers={"Authorization": f"Bearer {TOKEN}"}).status_code == 401
        assert client.get("/dictionary", headers={"X-API-Key": TOKEN}).status_code == 200
        assert client.put("/integrations/sites", headers=ADMIN, json={"domain": "https://wrong/path"}).status_code == 422
        assert client.put("/integrations/sites", headers=ADMIN, json={"domain": "Example.com.", "enabled": False}).status_code == 200
        assert client.put("/integrations/sites", headers=ADMIN, json={"allow_only": True}).status_code == 200
        assert client.put("/integrations/sites", headers=ADMIN, json={"domain": "example.com", "visit": True}).status_code == 200
    with managed(tmp_path) as client:
        rules = client.get("/integrations/sites", headers=ADMIN).json()
        assert rules["allow_only"]
        assert rules["sites"]["example.com"]["enabled"] is False
        assert rules["sites"]["example.com"]["last_used"] > 0


@pytest.mark.skipif(platform != "win32", reason="Autofill uses Windows DPAPI")
def test_autofill_presets_are_private_and_persist(tmp_path: Path) -> None:
    path = "/integrations/autofill"
    detail = "Avid Synthetic Private Address 82461"
    payload = {"label": "Personal", "fields": {"given_name": "Élodie", "address1": detail, "dob": "1999-04-26"}}
    with managed(tmp_path) as client:
        assert client.get(path).status_code == 401
        assert client.get(path + "/browser", headers=CLIENT_HEADERS).status_code == 403
        assert client.get(path + "/browser", headers=ADMIN).status_code == 403
        assert client.put(path, headers=ADMIN, json={"label": "Invalid", "fields": {"dob": "2999-10-01"}}).status_code == 422
        response = client.put(path, headers=ADMIN, json=payload)
        assert response.status_code == 200, response.text
        saved = response.json()
        assert saved["fields"]["address1"] == detail
        code = client.post("/integrations/pair/start", headers=ADMIN).json()["code"]
        assert client.post("/integrations/pair/confirm", headers={"Origin": ORIGIN}, json={"code": code}).status_code == 200
        assert client.get(path, headers=CLIENT_HEADERS).status_code == 403
        assert client.put(path, headers=CLIENT_HEADERS, json=payload).status_code == 403
        assert client.get(path + "/browser", headers=CLIENT_HEADERS).json() == [saved]
        assert client.get(path + "/browser", headers={**CLIENT_HEADERS, "X-API-Key": "wrong"}).status_code == 401
        assert client.get(path + "/browser", headers=CLIENT_HEADERS).headers["Cache-Control"] == "no-store"
    for database_file in tmp_path.glob("test.sqlite*"):
        assert detail.encode() not in database_file.read_bytes()
        assert b"Personal" not in database_file.read_bytes()
    with managed(tmp_path) as client:
        assert client.get(path, headers=ADMIN).json() == [saved]
        revised = client.put(path, headers=ADMIN, json={**saved, "label": "College"})
        assert revised.json()["label"] == "College"
        assert client.delete(path, params={"id": saved["id"]}, headers=ADMIN).status_code == 204
        assert client.get(path, headers=ADMIN).json() == []
