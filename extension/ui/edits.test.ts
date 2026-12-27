import { describe, expect, it } from "vitest";
import { analyze, attributions } from "../solver";
import type { Graph } from "../types";
import { addArgument, applyEdits, isEdited, NO_EDITS, setWeight, toggle } from "./edits";

const original: Graph = {
  claimId: "claim",
  nodes: [
    { id: "claim", kind: "claim", text: "C.", tau: 0.5, enabled: true },
    ...["a", "b", "c"].map((id) => ({ id, kind: "comment" as const, text: id, tau: 0.5, enabled: true })),
  ],
  edges: ["a", "b", "c"].map((id) => ({
    from: id, to: "claim", polarity: "support" as const, w: 1, rationale: "",
  })),
  dropped: [],
};
const strength = (g: Graph) => analyze(g, "qe").claimStrength;

describe("contesting the graph", () => {
  it("switching a comment off changes the result, and on again restores it", () => {
    const off = toggle(NO_EDITS, "a");
    expect(strength(applyEdits(original, off))).toBeLessThan(strength(original));
    expect(isEdited(toggle(off, "a"))).toBe(false);
  });

  it("changes a weight", () => {
    const g = applyEdits(original, setWeight(NO_EDITS, "a", 0.2));
    expect(g.edges.find((e) => e.from === "a")!.w).toBe(0.2);
  });

  it("adds a counter-argument as a user node", () => {
    const g = applyEdits(original, addArgument(NO_EDITS, "claim", "attack", "But no."));
    const added = g.nodes.at(-1)!;
    expect(added.kind).toBe("user");
    expect(g.edges.at(-1)).toMatchObject({ from: added.id, to: "claim", polarity: "attack", w: 1 });
    expect(strength(g)).toBeLessThan(strength(original));
  });

  it("can contest an added argument without id clashes", () => {
    const one = addArgument(NO_EDITS, "claim", "attack", "one");
    const two = addArgument(one, applyEdits(original, one).nodes.at(-1)!.id, "attack", "two");
    const ids = applyEdits(original, two).nodes.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(strength(applyEdits(original, two))).toBeGreaterThan(strength(applyEdits(original, one)));
  });

  it("reset restores the original result exactly, and never mutates it", () => {
    const before = JSON.stringify(original);
    const edited = addArgument(setWeight(toggle(NO_EDITS, "a"), "b", 0.1), "c", "attack", "x");
    applyEdits(original, edited);
    expect(JSON.stringify(original)).toBe(before);
    expect(analyze(applyEdits(original, NO_EDITS), "qe")).toEqual(analyze(original, "qe"));
  });

  it("re-solves a 100-node graph in under 100 ms", () => {
    const big: Graph = {
      claimId: "claim",
      nodes: [original.nodes[0]!, ...Array.from({ length: 100 }, (_, i) => ({
        id: `n${i}`, kind: "comment" as const, text: "", tau: 0.5, enabled: true,
      }))],
      edges: Array.from({ length: 100 }, (_, i) => ({
        from: `n${i}`, to: i < 10 ? "claim" : `n${Math.floor(i / 10) - 1}`,
        polarity: i % 3 ? "support" as const : "attack" as const, w: 0.8, rationale: "",
      })),
      dropped: [],
    };
    const start = performance.now();
    const g = applyEdits(big, toggle(NO_EDITS, "n3"));
    analyze(g, "qe");
    attributions(g, "qe");
    expect(performance.now() - start).toBeLessThan(100);
  });
});
