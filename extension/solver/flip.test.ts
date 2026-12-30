import { describe, expect, it } from "vitest";
import type { Edge, Graph } from "../types";
import { findFlip } from "./flip";
import { analyze } from "./index";

function star(...edges: [string, string, Edge["polarity"]][]): Graph {
  const node = (id: string, kind: "claim" | "comment") => ({ id, kind, text: id, tau: 0.5, enabled: true });
  return {
    claimId: "claim",
    nodes: [node("claim", "claim"), ...edges.map(([id]) => node(id, "comment"))],
    edges: edges.map(([from, to, polarity]) => ({ from, to, polarity, w: 1, rationale: "" })),
    dropped: [],
  };
}
const without = (g: Graph, ids: string[]) => ({
  ...g, nodes: g.nodes.map((n) => (ids.includes(n.id) ? { ...n, enabled: false } : n)),
});

describe("what would flip the verdict", () => {
  it("counts how many of three supporters must go", () => {
    // Three supporters: a = 1.5, strength 0.846. Two: a = 1, strength 0.75. One: 0.6.
    const graph = star(["a", "claim", "support"], ["b", "claim", "support"], ["c", "claim", "support"]);
    const flip = findFlip(graph, "qe")!;
    expect(flip.ignore).toHaveLength(2);
    expect(flip.verdict).toBe("contested");
  });

  it("gives a set that really changes the verdict, including through replies", () => {
    const graph = star(["a", "claim", "support"], ["b", "claim", "support"], ["c", "claim", "attack"],
      ["d", "c", "attack"], ["e", "claim", "support"]);
    const flip = findFlip(graph, "qe")!;
    expect(analyze(without(graph, flip.ignore), "qe").verdict).toBe(flip.verdict);
    expect(flip.verdict).not.toBe(analyze(graph, "qe").verdict);
  });

  it("finds nothing when there is too little debate or no short way", () => {
    expect(findFlip(star(["a", "claim", "support"]), "qe")).toBeNull();
    const many = Array.from({ length: 30 }, (_, i): [string, string, "support"] => [`s${i}`, "claim", "support"]);
    expect(findFlip(star(...many), "qe")).toBeNull();
  });

  it("is quick on a full-size thread", () => {
    const many = Array.from({ length: 150 }, (_, i): [string, string, "support" | "attack"] =>
      [`n${i}`, i < 40 ? "claim" : `n${i - 40}`, i % 3 ? "support" : "attack"]);
    const started = performance.now();
    findFlip(star(...many), "qe");
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
