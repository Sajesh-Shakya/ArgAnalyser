from fastapi.testclient import TestClient

from app import create_app
from tests.fakes import FakeProvider
from tests.test_app import BODY

UUID = "0f6c1c9e-1111-2222-3333-444455556666"
OTHER = "99999999-1111-2222-3333-444455556666"


def client(tmp_path):
    app = create_app(FakeProvider(parent={"a": "support"}), tmp_path / "cache", tmp_path / "uuid.txt")
    return TestClient(app, base_url="http://127.0.0.1")


def post(web, origin):
    return web.post("/analyze", json=BODY, headers={"Origin": origin})


def test_the_first_firefox_addon_to_connect_is_remembered(tmp_path):
    web = client(tmp_path)
    assert post(web, f"moz-extension://{UUID}").status_code == 200
    assert post(web, f"moz-extension://{UUID}").status_code == 200
    assert (tmp_path / "uuid.txt").read_text().strip() == UUID


def test_a_second_addon_is_refused_and_told_how_to_replace_the_first(tmp_path):
    web = client(tmp_path)
    post(web, f"moz-extension://{UUID}")
    reply = post(web, f"moz-extension://{OTHER}")
    assert reply.status_code == 403
    assert "delete server/firefox-uuid.txt" in reply.json()["detail"]


def test_web_pages_are_refused_and_remember_nothing(tmp_path):
    assert post(client(tmp_path), "https://example.com").status_code == 403
    assert not (tmp_path / "uuid.txt").exists()
