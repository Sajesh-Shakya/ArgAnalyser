import type { Edge, Graph, Node } from "../types";

/** The user's changes, kept apart from the analysed graph so that reset is exact. */
export type Edits = {
  off: ReadonlySet<string>;
  weights: ReadonlyMap<string, number>;
  added: readonly { node: Node; edge: Edge }[];
};

export const NO_EDITS: Edits = { off: new Set(), weights: new Map(), added: [] };

export const isEdited = (e: Edits) => e.off.size > 0 || e.weights.size > 0 || e.added.length > 0;

export function toggle(edits: Edits, id: string): Edits {
  const off = new Set(edits.off);
  if (!off.delete(id)) off.add(id);
  return { ...edits, off };
}

/** Each comment has one outgoing edge, so a weight is named by the edge's source. */
export const setWeight = (edits: Edits, from: string, w: number): Edits => ({
  ...edits,
  weights: new Map(edits.weights).set(from, w),
});

export function addArgument(edits: Edits, to: string, polarity: Edge["polarity"], text: string): Edits {
  const id = `user:${edits.added.length + 1}`;
  return {
    ...edits,
    added: [
      ...edits.added,
      {
        node: { id, kind: "user", text, tau: 0.5, enabled: true },
        edge: { from: id, to, polarity, w: 1, rationale: "Added by you" },
      },
    ],
  };
}

export function applyEdits(graph: Graph, edits: Edits): Graph {
  const nodes = [...graph.nodes, ...edits.added.map((a) => a.node)];
  const edges = [...graph.edges, ...edits.added.map((a) => a.edge)];
  return {
    ...graph,
    nodes: nodes.map((n) => (edits.off.has(n.id) ? { ...n, enabled: false } : n)),
    edges: edges.map((e) => (edits.weights.has(e.from) ? { ...e, w: edits.weights.get(e.from)! } : e)),
  };
}
