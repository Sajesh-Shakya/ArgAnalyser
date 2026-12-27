import json
from pathlib import Path

from fastapi.testclient import TestClient

from app import ORIGIN, create_app
from extract.llm import LLMUnavailable
from tests.fakes import FakeProvider

THREAD = {"source": "test", "title": "t", "truncated": False,
          "comments": [{"id": "a", "parentId": None, "author": "x", "text": "yes"}]}
BODY = {"thread": THREAD, "claim": "It is so."}


def client(tmp_path, provider):
    return TestClient(create_app(provider, tmp_path), base_url="http://127.0.0.1",
                      headers={"Origin": ORIGIN})


def test_origin_is_the_pinned_extension():
    key = json.loads((Path(__file__).parents[2] / "extension/extension-id.json").read_text())
    assert ORIGIN == f"chrome-extension://{key['id']}"


def test_analyze_returns_a_graph(tmp_path):
    reply = client(tmp_path, FakeProvider(parent={"a": "support"})).post("/analyze", json=BODY)
    assert reply.status_code == 200
    assert reply.json()["edges"] == [
        {"from": "a", "to": "claim", "polarity": "support", "w": 1.0, "rationale": "r"}]


def test_same_content_is_answered_from_the_cache(tmp_path):
    provider = FakeProvider(parent={"a": "support"})
    web = client(tmp_path, provider)
    first = web.post("/analyze", json=BODY).json()
    assert web.post("/analyze", json=BODY).json() == first
    assert len(provider.calls) == 1
    web.post("/analyze", json=BODY | {"claim": "Something else."})
    assert len(provider.calls) == 2


def test_other_origins_are_refused(tmp_path):
    provider = FakeProvider()
    web = client(tmp_path, provider)
    for origin in ["https://evil.example", "null", ""]:
        assert web.post("/analyze", json=BODY, headers={"Origin": origin}).status_code == 403
    assert provider.calls == []


def test_other_host_names_are_refused(tmp_path):
    web = client(tmp_path, FakeProvider())
    assert web.post("/analyze", json=BODY, headers={"Host": "evil.example"}).status_code == 400


def test_failures_are_reported_not_swallowed(tmp_path):
    class Down:
        name = "down"

        def complete(self, *_):
            raise LLMUnavailable("No Claude API credentials.")

    reply = client(tmp_path, Down()).post("/analyze", json=BODY)
    assert reply.status_code == 502 and "credentials" in reply.json()["detail"]

    reply = client(tmp_path, FakeProvider(faults=["invalid", "invalid"])).post("/analyze", json=BODY)
    assert reply.status_code == 502 and "twice" in reply.json()["detail"]
    assert list(tmp_path.iterdir()) == []


def test_claim_endpoint(tmp_path):
    reply = client(tmp_path, FakeProvider()).post("/claim", json={"thread": THREAD})
    assert reply.json() == {"claim": "Proposed claim."}
