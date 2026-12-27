import json
from pathlib import Path

import pytest

from extract.pipeline import extract, propose_claim
from extract.replay import ReplayProvider
from extract.schemas import Thread

ROOT = Path(__file__).resolve().parents[2]
RECORDED = sorted((ROOT / "eval/fixtures/replies").glob("*.json"))


@pytest.mark.skipif(not RECORDED, reason="no replies recorded yet: needs an API key once")
@pytest.mark.parametrize("path", RECORDED, ids=lambda p: p.stem)
def test_recorded_replies_give_a_graph(path):
    thread = Thread(**json.loads((ROOT / "eval/threads" / path.name).read_text()))
    provider = ReplayProvider(path)
    graph = extract(thread, propose_claim(thread, provider), provider)
    assert len(graph.edges) == len(graph.nodes) - 1 >= 1
