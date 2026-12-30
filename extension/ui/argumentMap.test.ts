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

describe("the argument map", () => {
  it("gathers comments under their argument, wherever they were made", () => {
    expect(argumentMap(graph).blocks.map((b) => [b.title, b.side, b.comments])).toEqual([
      ["It is cheap", "for", ["a", "b"]],
      ["It breaks", "against", ["c", "d"]],
      ["Other comments", "for", ["e"]],
    ]);
  });
  it("links arguments through the replies between their comments", () => {
    expect(argumentMap(graph).links).toEqual([
      { from: "argument:1", to: "argument:0", polarity: "attack", count: 1 },
      { from: "rest:for", to: "argument:1", polarity: "attack", count: 1 },
    ]);
  });
  it("shows the comments themselves when nothing was grouped", () => {
    const { blocks } = argumentMap({ ...graph, arguments: undefined });
    expect(blocks.map((b) => [b.title, b.kind])).toEqual([
      ["text a", "single"], ["text d", "single"], ["Other comments", "rest"], ["Other comments", "rest"],
    ]);
  });
  it("keeps the user's own argument apart from the crowd", () => {
    const mine = { ...node("user:1"), kind: "user" as const };
    const { blocks } = argumentMap({ ...graph, nodes: [...graph.nodes, mine], edges: [...graph.edges, edge("user:1", "claim", "support")] });
    expect(blocks.find((b) => b.key === "user:1")?.title).toBe("text user:1");
  });
});
