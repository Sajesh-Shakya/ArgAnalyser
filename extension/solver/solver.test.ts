import { describe, expect, it } from "vitest";
import type { Edge, Graph, Node } from "../types";
import { analyze, attributions, CycleError, solve, verdictOf, type Semantics } from "./index";
import offTopic from "../../eval/fixtures/offtopic_graph.json";
import json from "../../eval/fixtures/uncertainpy_trees.json";

const node = (id: string, tau = 0.5, kind: Node["kind"] = "comment"): Node => ({
  id, kind, text: id, tau, enabled: true,
});
const edge = (from: string, to: string, polarity: Edge["polarity"], w = 1): Edge => ({
  from, to, polarity, w, rationale: "",
});
const graph = (nodes: Node[], edges: Edge[]): Graph => ({
  claimId: "claim",
  nodes: [node("claim", 0.5, "claim"), ...nodes],
  edges,
  dropped: [],
});
const star = (supporters: number, attackers: number): Graph => {
  const s = Array.from({ length: supporters }, (_, i) => `s${i}`);
  const a = Array.from({ length: attackers }, (_, i) => `a${i}`);
  return graph(
    [...s, ...a].map((id) => node(id)),
    [...s.map((id) => edge(id, "claim", "support")), ...a.map((id) => edge(id, "claim", "attack"))],
  );
};
const claim = (g: Graph, sem: Semantics) => solve(g, sem).get("claim")!;

describe("PLAN.md 4.3 table", () => {
  it.each([
    [1, 0, 0.75, 0.6],
    [2, 0, 0.875, 0.75],
    [2, 1, 0.625, 0.6],
    [5, 2, 0.609, 0.846],
    [20, 10, 0.5, 0.981],
  ])("%i supporters / %i attackers", (s, a, dfquad, qe) => {
    expect(claim(star(s, a), "dfquad")).toBeCloseTo(dfquad, 3);
    expect(claim(star(s, a), "qe")).toBeCloseTo(qe, 3);
  });
});

describe("nested replies and weights", () => {
  const rebutted = graph(
    [node("s"), node("r")],
    [edge("s", "claim", "support"), edge("r", "s", "attack")],
  );

  it("a supporter attacked by one reply", () => {
    expect(claim(rebutted, "dfquad")).toBeCloseTo(0.625, 3);
    expect(claim(rebutted, "qe")).toBeCloseTo(0.569, 3);
  });

  it("one supporter with w = 0.3 under DF-QuAD", () => {
    const g = graph([node("s")], [edge("s", "claim", "support", 0.3)]);
    expect(claim(g, "dfquad")).toBeCloseTo(0.575, 3);
  });

  it.each<Semantics>(["qe", "dfquad"])("w = 0 is the same as no edge (%s)", (sem) => {
    const base = [node("s"), node("t")];
    const without = graph(base, [edge("s", "claim", "support")]);
    const zero = graph(base, [edge("s", "claim", "support"), edge("t", "claim", "attack", 0)]);
    expect(solve(zero, sem)).toEqual(solve(without, sem));
  });

  it("a disabled comment contributes nothing", () => {
    const off = { ...rebutted, nodes: rebutted.nodes.map((n) => (n.id === "r" ? { ...n, enabled: false } : n)) };
    expect(claim(off, "dfquad")).toBeCloseTo(0.75, 3);
  });
});

describe("invalid graphs", () => {
  it("raises on a cycle", () => {
    const g = graph(
      [node("a"), node("b")],
      [edge("a", "b", "support"), edge("b", "a", "attack")],
    );
    expect(() => solve(g, "qe")).toThrow(CycleError);
  });

  it("raises on an edge to an unknown node", () => {
    const g = graph([node("a")], [edge("a", "nope", "support")]);
    expect(() => solve(g, "qe")).toThrow(/unknown node/);
  });
});

describe("verdict", () => {
  it("uses cut-offs at 1/3 and 2/3", () => {
    expect(verdictOf(0.67)).toBe("valid");
    expect(verdictOf(2 / 3)).toBe("contested");
    expect(verdictOf(1 / 3)).toBe("contested");
    expect(verdictOf(0.33)).toBe("invalid");
  });

  it("says not enough debate under three comments", () => {
    expect(analyze(star(2, 0), "qe").verdict).toBe("not_enough_debate");
    expect(analyze(star(3, 0), "qe").verdict).toBe("valid");
  });

  it("counts merged duplicates as separate comments", () => {
    const g = graph([{ ...node("m"), members: ["x", "y", "z"] }], [edge("m", "claim", "support")]);
    expect(analyze(g, "qe").verdict).not.toBe("not_enough_debate");
  });

  it("reports when the two semantics disagree", () => {
    expect(analyze(star(20, 10), "qe").semanticsDisagree).toBe(true);
    expect(analyze(star(3, 0), "qe").semanticsDisagree).toBe(false);
  });
});

describe("attributions", () => {
  it("reports removal impact and G-RAE per edge", () => {
    const g = graph([node("s")], [edge("s", "claim", "support", 0.3)]);
    const [a] = attributions(g, "dfquad");
    // claim = 0.5 + 0.5 * (0.5 * w), so slope 0.25 and removal drops 0.075
    expect(a!.grae).toBeCloseTo(0.25, 4);
    expect(a!.removalImpact).toBeCloseTo(-0.075, 6);
  });

  it("keeps the perturbed weight within [0, 1]", () => {
    const g = graph([node("s")], [edge("s", "claim", "support", 1)]);
    expect(attributions(g, "dfquad")[0]!.grae).toBeCloseTo(0.25, 4);
  });

  it("shows removal impact where QE's slope is zero", () => {
    const all = attributions(star(1, 1), "qe");
    for (const a of all) {
      expect(a.grae).toBeCloseTo(0, 3);
      expect(Math.abs(a.removalImpact)).toBeGreaterThan(0.05);
    }
  });
});

type Fixtures = {
  trees: { name: string; graph: Graph; expected: Record<Semantics, Record<string, number>> }[];
};
const fixtures = json as unknown as Fixtures;

describe("agreement with Uncertainpy", () => {
  it("has 50 trees", () => expect(fixtures.trees).toHaveLength(50));

  it.each<Semantics>(["qe", "dfquad"])("matches every node to within 0.005 (%s)", (sem) => {
    for (const tree of fixtures.trees) {
      const g = tree.graph;
      const got = solve(g, sem);
      for (const [id, want] of Object.entries(tree.expected[sem])) {
        expect(Math.abs(got.get(id)! - want), `${tree.name} ${id}`).toBeLessThan(0.005);
      }
    }
  });
});

describe("the user's own arguments", () => {
  it("do not count towards having enough debate in the thread", () => {
    const g = graph(
      [node("a"), node("u1", 0.5, "user"), node("u2", 0.5, "user")],
      [edge("a", "claim", "support"), edge("u1", "claim", "support"), edge("u2", "claim", "support")],
    );
    expect(analyze(g, "qe").verdict).toBe("not_enough_debate");
  });
});

describe("extraction of an all off-topic thread", () => {
  it("gives Not enough debate", () => {
    expect(analyze(offTopic as Graph, "qe").verdict).toBe("not_enough_debate");
  });
});
