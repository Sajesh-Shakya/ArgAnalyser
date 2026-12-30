import type { Graph } from "../types";
import { sides } from "./tree";

export type Side = "for" | "against";
export type Block = {
  key: string;
  side: Side;
  title: string;
  /** Graph nodes in this argument, and every comment behind them. */
  nodes: string[];
  comments: string[];
  kind: "argument" | "single" | "rest";
};
/** Replies made by one argument's comments to another's. */
export type Link = { from: string; to: string; polarity: "support" | "attack"; count: number };

const MOST_SINGLE = 6;

/** The debate as a few general arguments and the replies between them. */
export function argumentMap(graph: Graph): { blocks: Block[]; links: Link[] } {
  const side = sides(graph);
  const nodes = graph.nodes.filter((n) => side.has(n.id));
  const members = new Map(nodes.map((n) => [n.id, n.members ?? [n.id]]));
  const direct = new Set(graph.edges.filter((e) => e.to === graph.claimId).map((e) => e.from));

  const blocks: Block[] = (graph.arguments ?? []).map((a, i) => ({
    key: `argument:${i}`, side: a.side, title: a.title, nodes: [], comments: [], kind: "argument",
  }));
  const argumentOf = new Map((graph.arguments ?? []).flatMap((a, i) => a.members.map((id) => [id, blocks[i]!])));
  const loose: typeof nodes = [];
  for (const node of nodes) {
    const block = argumentOf.get(node.id);
    if (block) {
      block.nodes.push(node.id);
      block.comments.push(...members.get(node.id)!);
    } else loose.push(node);
  }

  for (const its of ["for", "against"] as const) {
    const left = loose.filter((n) => side.get(n.id) === its);
    const grouped = blocks.some((b) => b.side === its);
    // Without groups, show some comments themselves. The user's own always stand alone.
    const single = left.filter((n) => n.kind === "user")
      .concat(grouped ? [] : left.filter((n) => n.kind !== "user" && direct.has(n.id)).slice(0, MOST_SINGLE));
    for (const n of single) {
      blocks.push({ key: n.id, side: its, title: n.text, nodes: [n.id], comments: members.get(n.id)!, kind: "single" });
    }
    const rest = left.filter((n) => !single.includes(n));
    if (rest.length) {
      blocks.push({ key: `rest:${its}`, side: its, title: "Other comments", kind: "rest",
        nodes: rest.map((n) => n.id), comments: rest.flatMap((n) => members.get(n.id)!) });
    }
  }

  const home = new Map(blocks.flatMap((b) => b.nodes.map((id) => [id, b.key])));
  const links = new Map<string, Link>();
  for (const { from, to, polarity } of graph.edges) {
    const a = home.get(from)!;
    const b = home.get(to);
    if (!b || a === b) continue;
    const key = `${a} ${b} ${polarity}`;
    const link = links.get(key) ?? { from: a, to: b, polarity, count: 0 };
    link.count += members.get(from)!.length;
    links.set(key, link);
  }
  const rank = { argument: 0, single: 0, rest: 1 };
  return {
    blocks: blocks.filter((b) => b.nodes.length)
      .sort((a, b) => rank[a.kind] - rank[b.kind] || b.comments.length - a.comments.length),
    links: [...links.values()].sort((a, b) => b.count - a.count),
  };
}
