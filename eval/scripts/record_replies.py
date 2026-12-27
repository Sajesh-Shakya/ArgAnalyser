"""Run the saved threads through the real model and keep its replies for the tests.

Needs Claude API credentials and costs a few cents to a few tens of cents per thread.

    cd server && uv run python ../eval/scripts/record_replies.py
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "server"))

from extract.llm import AnthropicProvider  # noqa: E402
from extract.pipeline import extract, propose_claim  # noqa: E402
from extract.replay import ReplayProvider  # noqa: E402
from extract.schemas import Thread  # noqa: E402

for path in sorted((ROOT / "eval/threads").glob("*.json")):
    thread = Thread(**json.loads(path.read_text()))
    provider = ReplayProvider(ROOT / "eval/fixtures/replies" / path.name, AnthropicProvider())
    claim = propose_claim(thread, provider)
    graph = extract(thread, claim, provider)
    print(f"{path.stem}: {claim}\n  {len(graph.nodes) - 1} kept, {len(graph.dropped)} dropped")
