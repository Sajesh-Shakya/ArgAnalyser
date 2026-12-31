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
/** An argument with the other side's arguments that clash with it folded inside. */
export type Point = Block & { answers: Block[] };

const MOST_SINGLE = 6;

/** The debate as a short list of general arguments, each appearing exactly once. */
export function argumentMap(graph: Graph): Point[] {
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
      blocks.push({ key: n.id, side: its, title: graph.points?.[n.id] ?? n.text, nodes: [n.id], comments: members.get(n.id)!, kind: "single" });
    }
    const rest = left.filter((n) => !single.includes(n));
    if (rest.length) {
      blocks.push({ key: `rest:${its}`, side: its, title: "Other comments", kind: "rest",
        nodes: rest.map((n) => n.id), comments: rest.flatMap((n) => members.get(n.id)!) });
    }
  }

  const home = new Map(blocks.flatMap((b) => b.nodes.map((id) => [id, b.key])));
  const clashes = new Map<string, number>(); // replies in either direction between two arguments
  for (const { from, to, polarity } of graph.edges) {
    const [a, b] = [home.get(from)!, home.get(to)];
    if (polarity !== "attack" || !b) continue;
    for (const key of [`${a} ${b}`, `${b} ${a}`]) clashes.set(key, (clashes.get(key) ?? 0) + members.get(from)!.length);
  }

  // Biggest first: each argument goes under the bigger one it clashes with most, or stands alone.
  const points: Point[] = [];
  const bySize = (a: Block, b: Block) => b.comments.length - a.comments.length;
  for (const block of blocks.filter((b) => b.nodes.length && b.kind !== "rest").sort(bySize)) {
    const mine = block.nodes.some((id) => id.startsWith("user:")); // never hidden inside another
    let under: Point | undefined;
    let most = 0;
    for (const point of mine ? [] : points) {
      const n = point.side === block.side ? 0 : (clashes.get(`${block.key} ${point.key}`) ?? 0);
      if (n > most) [under, most] = [point, n];
    }
    if (under) under.answers.push(block);
    else points.push({ ...block, answers: [] });
  }
  return points.concat(blocks.filter((b) => b.kind === "rest").sort(bySize).map((b) => ({ ...b, answers: [] })));
}
