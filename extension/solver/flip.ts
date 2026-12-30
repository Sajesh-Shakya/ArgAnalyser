import type { Graph } from "../types";
import { analyze, solve, verdictOf, type Semantics, type Verdict } from "./index.ts";

export type Flip = { ignore: string[]; verdict: Verdict };
const MOST = 6;

/** A small set of comments that, ignored, changes the verdict. Greedy: each step ignores the
 * comment that moves the claim furthest, so the set is small but not proven smallest. */
export function findFlip(graph: Graph, semantics: Semantics): Flip | null {
  const start = analyze(graph, semantics);
  if (start.verdict === "not_enough_debate") return null;

  const toward = (direction: 1 | -1): Flip | null => {
    let current = graph;
    const ignore: string[] = [];
    while (ignore.length < MOST) {
      let best: { id: string; graph: Graph; strength: number } | null = null;
      let reach = solve(current, semantics).get(graph.claimId)!;
      for (const node of current.nodes) {
        if (node.id === graph.claimId || !node.enabled) continue;
        const without = {
          ...current,
          nodes: current.nodes.map((n) => (n.id === node.id ? { ...n, enabled: false } : n)),
        };
        const strength = solve(without, semantics).get(graph.claimId)!;
        if ((strength - reach) * direction > 1e-9) {
          reach = strength;
          best = { id: node.id, graph: without, strength };
        }
      }
      if (!best) return null;
      ignore.push(best.id);
      current = best.graph;
      if (verdictOf(best.strength) !== start.verdict) {
        return { ignore, verdict: verdictOf(best.strength) };
      }
    }
    return null;
  };

  const found = [toward(-1), toward(1)].filter((f) => f !== null);
  return found.sort((a, b) => a.ignore.length - b.ignore.length)[0] ?? null;
}
