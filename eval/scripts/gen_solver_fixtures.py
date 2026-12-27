"""Generate solver test values with Uncertainpy (PLAN.md M1).

Uncertainpy has no licence file: it is installed to produce numbers, and none of
its code is copied into this repository. Run:

    uv run --python 3.12 \
      --with git+https://github.com/nicopotyka/Uncertainpy@cdf67c2 --with matplotlib \
      eval/scripts/gen_solver_fixtures.py

Use bag.add_argument(...). Assigning to bag.arguments[id] silently leaves every
strength at 0.5.
"""

import json
import random
from pathlib import Path

from uncertainpy.gradual.Argument import Argument
from uncertainpy.gradual.BAG import BAG
from uncertainpy.gradual.algorithms.RK4 import RK4
from uncertainpy.gradual.semantics.ContinuousDFQuADModel import ContinuousDFQuADModel
from uncertainpy.gradual.semantics.QuadraticEnergyModel import QuadraticEnergyModel

OUT = Path(__file__).resolve().parents[1] / "fixtures" / "uncertainpy_trees.json"
MODELS = {"qe": QuadraticEnergyModel, "dfquad": ContinuousDFQuADModel}


def random_tree(rng):
    nodes = [{"id": "claim", "kind": "claim", "text": "claim", "tau": 0.5, "enabled": True}]
    edges = []
    for i in range(rng.randint(1, 30)):
        node_id = f"c{i}"
        parent = rng.choice(nodes)["id"]
        nodes.append({"id": node_id, "kind": "comment", "text": node_id,
                      "tau": round(rng.random(), 3), "enabled": True})
        edges.append({"from": node_id, "to": parent, "polarity": rng.choice(["support", "attack"]),
                      "w": round(rng.random(), 3), "rationale": ""})
    return {"claimId": "claim", "nodes": nodes, "edges": edges, "dropped": []}


def strengths(graph, model_class):
    bag = BAG()
    args = {n["id"]: bag.add_argument(Argument(n["id"], n["tau"])) for n in graph["nodes"]}
    for e in graph["edges"]:
        add = bag.add_support if e["polarity"] == "support" else bag.add_attack
        add(args[e["from"]], args[e["to"]], e["w"])
    model = model_class(BAG=bag)
    model.approximator = RK4(model)
    model.solve(delta=0.05, epsilon=1e-7)
    return {name: round(a.strength, 8) for name, a in bag.arguments.items()}


def main():
    rng = random.Random(20261227)
    trees = []
    for i in range(50):
        graph = random_tree(rng)
        trees.append({"name": f"tree{i}", "graph": graph,
                      "expected": {k: strengths(graph, m) for k, m in MODELS.items()}})
    moved = sum(abs(t["expected"]["qe"]["claim"] - 0.5) > 1e-3 for t in trees)
    assert moved > 40, f"only {moved} claims moved from 0.5; Uncertainpy was not set up correctly"
    OUT.write_text(json.dumps({"uncertainpy": "cdf67c2", "trees": trees}, separators=(",", ":")) + "\n")
    print(f"wrote {OUT} ({moved}/50 claims moved from 0.5)")


if __name__ == "__main__":
    main()
