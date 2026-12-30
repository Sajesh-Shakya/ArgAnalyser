import { describe, expect, it } from "vitest";
import type { Edge, Graph } from "../types";
import { ancestors, radial, sides, tally } from "./tree";

const node = (id: string, extra = {}) => ({ id, kind: "comment" as const, text: id, tau: 0.5, enabled: true, ...extra });
const edge = (from: string, to: string, polarity: Edge["polarity"]) => ({ from, to, polarity, w: 1, rationale: "" });
const graph: Graph = {
  claimId: "claim",
  nodes: [{ ...node("claim"), kind: "claim" }, node("a", { members: ["a", "a2"] }), node("b"), node("c"), node("d", { enabled: false })],
  edges: [edge("a", "claim", "support"), edge("b", "claim", "attack"), edge("c", "b", "attack"), edge("d", "c", "attack")],
  dropped: [],
};

describe("sides of the debate", () => {
  it("counts disputing a critic as helping the claim", () => {
    expect(Object.fromEntries(sides(graph))).toEqual({ a: "for", b: "against", c: "for", d: "against" });
  });
  it("tallies merged comments and skips ignored ones", () => {
    expect(tally(graph)).toEqual({ for: 3, against: 1 });
  });
  it("gives every node its own place in the drawing", () => {
    const spots = [...radial(graph).values()].map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`);
    expect(new Set(spots).size).toBe(graph.nodes.length);
  });
  it("lists the way up to the claim", () => {
    expect(ancestors(graph, "d")).toEqual(["c", "b"]);
  });
});
