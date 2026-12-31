import { describe, expect, it } from "vitest";
import type { Edge, Graph } from "../types";
import { argumentMap } from "./argumentMap";

const node = (id: string, members?: string[]) =>
  ({ id, kind: "comment" as const, text: `text ${id}`, tau: 0.5, enabled: true, ...(members && { members }) });
const edge = (from: string, to: string, polarity: Edge["polarity"]) => ({ from, to, polarity, w: 1, rationale: "" });
// a and b (one node) back the claim; c and d dispute them in different places; e is on its own.
const graph: Graph = {
  claimId: "claim",
  nodes: [{ ...node("claim"), kind: "claim" }, node("a", ["a", "b"]), node("c"), node("d"), node("e")],
  edges: [edge("a", "claim", "support"), edge("c", "a", "attack"), edge("d", "claim", "attack"), edge("e", "d", "attack")],
  dropped: [],
  arguments: [
    { title: "It is cheap", side: "for", members: ["a", "b"] },
    { title: "It breaks", side: "against", members: ["c", "d"] },
  ],
};

const shape = (g: Graph) =>
  argumentMap(g).map((p) => [p.title, p.comments, p.answers.map((a) => a.title)]);

describe("the argument map", () => {
  it("gathers comments under their argument and folds the other side's answer inside", () => {
    expect(shape(graph)).toEqual([
      ["It is cheap", ["a", "b"], ["It breaks"]],
      ["Other comments", ["e"], []],
    ]);
  });
  it("lists each argument exactly once", () => {
    const all = argumentMap(graph).flatMap((p) => [p, ...p.answers]);
    expect(all.flatMap((b) => b.comments).sort()).toEqual(["a", "b", "c", "d", "e"]);
  });
  it("keeps arguments that never answer each other side by side", () => {
    const apart = { ...graph, edges: graph.edges.filter((e) => e.from !== "c") };
    expect(shape(apart).map(([title]) => title)).toEqual(["It is cheap", "It breaks", "Other comments"]);
  });
  it("shows the comments themselves when nothing was grouped", () => {
    const points = argumentMap({ ...graph, arguments: undefined });
    expect(points.map((b) => [b.title, b.kind])).toEqual([
      ["text a", "single"], ["text d", "single"], ["Other comments", "rest"], ["Other comments", "rest"],
    ]);
  });
  it("keeps the user's own argument in sight", () => {
    const mine = { ...node("user:1"), kind: "user" as const };
    const points = argumentMap({ ...graph, nodes: [...graph.nodes, mine], edges: [...graph.edges, edge("user:1", "a", "attack")] });
    expect(points.find((b) => b.key === "user:1")?.title).toBe("text user:1");
  });
});
