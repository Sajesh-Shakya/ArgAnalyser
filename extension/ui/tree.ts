import type { Graph } from "../types";
import type { Row } from "./ArgumentCard";

export type Branch = { row: Row; replies: Branch[] };

/** Rows arranged as the debate runs: each under the comment it answers, order kept. */
export function branches(rows: Row[], claimId: string): Branch[] {
  const all = new Map(rows.map((row): [string, Branch] => [row.node.id, { row, replies: [] }]));
  const top: Branch[] = [];
  for (const branch of all.values()) {
    const { to } = branch.row.edge;
    (to === claimId ? top : all.get(to)!.replies).push(branch);
  }
  return top;
}

/** The comments between this one and the claim, nearest first. */
export function ancestors(graph: Graph, id: string): string[] {
  const target = new Map(graph.edges.map((e) => [e.from, e.to]));
  const chain: string[] = [];
  for (let at = target.get(id); at && at !== graph.claimId; at = target.get(at)) chain.push(at);
  return chain;
}

/** Whether each argument ends up helping the claim: disputing a critic helps it. */
export function sides(graph: Graph): Map<string, "for" | "against"> {
  const edges = new Map(graph.edges.map((e) => [e.from, e]));
  return new Map(graph.edges.map((edge) => {
    const attacks = [edge.from, ...ancestors(graph, edge.from)]
      .filter((id) => edges.get(id)!.polarity === "attack").length;
    return [edge.from, attacks % 2 ? "against" : "for"];
  }));
}

/** Comments on each side, counting merged duplicates and leaving out ignored ones. */
export function tally(graph: Graph): { for: number; against: number } {
  const count = { for: 0, against: 0 };
  const side = sides(graph);
  for (const node of graph.nodes) {
    const its = side.get(node.id);
    if (its && node.enabled) count[its] += node.members?.length || 1;
  }
  return count;
}

/** Positions for a radial tree: the claim in the middle, each branch in its own slice. */
export function radial(graph: Graph): Map<string, { x: number; y: number }> {
  const replies = new Map<string, string[]>();
  for (const { from, to } of graph.edges) replies.set(to, [...(replies.get(to) ?? []), from]);
  const leaves = (id: string): number =>
    replies.get(id)?.reduce((n, child) => n + leaves(child), 0) ?? 1;
  const at = new Map<string, { x: number; y: number }>();
  const place = (id: string, depth: number, from: number, to: number) => {
    const angle = (from + to) / 2;
    at.set(id, { x: depth * 90 * Math.cos(angle), y: depth * 90 * Math.sin(angle) });
    const each = (to - from) / leaves(id);
    for (const child of replies.get(id) ?? []) {
      const end = from + each * leaves(child);
      place(child, depth + 1, from, end);
      from = end;
    }
  };
  place(graph.claimId, 0, -Math.PI / 2, 1.5 * Math.PI);
  return at;
}
