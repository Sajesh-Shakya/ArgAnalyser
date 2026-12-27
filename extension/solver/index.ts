import type { Edge, Graph, Node } from "../types";

/** The only solver (PLAN.md 4.3). Python only produces test values for it. */

export type Semantics = "qe" | "dfquad";
export type Verdict = "valid" | "invalid" | "contested" | "not_enough_debate";

export type Analysis = {
  claimStrength: number;
  verdict: Verdict;
  strengths: Map<string, number>;
  /** True when the other semantics would give a different verdict. */
  semanticsDisagree: boolean;
};

export type Attribution = {
  edge: Edge;
  /** Slope of the claim's strength with respect to this edge's weight. */
  grae: number;
  /** Change in the claim's strength if this edge's weight were 0. */
  removalImpact: number;
};

export const MIN_COMMENTS = 3;
const PERTURBATION = 1e-5;

export class CycleError extends Error {
  constructor(id: string) {
    super(`argument graph has a cycle through "${id}"`);
    this.name = "CycleError";
  }
}

const product = (xs: number[]) => 1 - xs.reduce((acc, x) => acc * (1 - x), 1);
const sum = (xs: number[]) => xs.reduce((acc, x) => acc + x, 0);

const aggregate: Record<Semantics, (support: number[], attack: number[]) => number> = {
  qe: (s, a) => sum(s) - sum(a),
  dfquad: (s, a) => product(s) - product(a),
};

const influence: Record<Semantics, (a: number) => number> = {
  qe: (a) => {
    const m = Math.max(0, a) ** 2;
    return m / (1 + m);
  },
  dfquad: (a) => Math.max(0, a),
};

function incomingEdges(graph: Graph): Map<string, Edge[]> {
  const incoming = new Map<string, Edge[]>(graph.nodes.map((n) => [n.id, []]));
  for (const edge of graph.edges) {
    const into = incoming.get(edge.to);
    if (!into || !incoming.has(edge.from)) {
      throw new Error(`edge ${edge.from} -> ${edge.to} refers to an unknown node`);
    }
    into.push(edge);
  }
  return incoming;
}

export function solve(graph: Graph, semantics: Semantics): Map<string, number> {
  const nodes = new Map<string, Node>(graph.nodes.map((n) => [n.id, n]));
  const incoming = incomingEdges(graph);
  const strengths = new Map<string, number>();
  const visiting = new Set<string>();

  const strength = (id: string): number => {
    const known = strengths.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) throw new CycleError(id);
    visiting.add(id);

    const support: number[] = [];
    const attack: number[] = [];
    for (const edge of incoming.get(id)!) {
      // A disabled node keeps a strength of its own but sends nothing on.
      const x = strength(edge.from) * (nodes.get(edge.from)!.enabled ? edge.w : 0);
      (edge.polarity === "support" ? support : attack).push(x);
    }

    const { tau } = nodes.get(id)!;
    const a = aggregate[semantics](support, attack);
    const value = tau - tau * influence[semantics](-a) + (1 - tau) * influence[semantics](a);
    visiting.delete(id);
    strengths.set(id, value);
    return value;
  };

  for (const node of graph.nodes) strength(node.id);
  return strengths;
}

export function verdictOf(strength: number): Exclude<Verdict, "not_enough_debate"> {
  if (strength > 2 / 3) return "valid";
  if (strength < 1 / 3) return "invalid";
  return "contested";
}

/** Thread comments that survived filtering, counting every member of a merged node. */
function commentCount(graph: Graph): number {
  return sum(graph.nodes.filter((n) => n.kind === "comment").map((n) => n.members?.length || 1));
}

export function analyze(graph: Graph, semantics: Semantics): Analysis {
  const strengths = solve(graph, semantics);
  const claimStrength = strengths.get(graph.claimId)!;
  const other = solve(graph, semantics === "qe" ? "dfquad" : "qe").get(graph.claimId)!;
  const enough = commentCount(graph) >= MIN_COMMENTS;
  return {
    claimStrength,
    strengths,
    verdict: enough ? verdictOf(claimStrength) : "not_enough_debate",
    semanticsDisagree: enough && verdictOf(claimStrength) !== verdictOf(other),
  };
}

export function attributions(graph: Graph, semantics: Semantics): Attribution[] {
  const claimAt = (index: number, w: number) => {
    const edges = graph.edges.map((e, i) => (i === index ? { ...e, w } : e));
    return solve({ ...graph, edges }, semantics).get(graph.claimId)!;
  };
  const base = solve(graph, semantics).get(graph.claimId)!;

  return graph.edges.map((edge, i) => {
    const step = edge.w + PERTURBATION <= 1 ? PERTURBATION : -PERTURBATION;
    return {
      edge,
      grae: (claimAt(i, edge.w + step) - base) / step,
      removalImpact: claimAt(i, 0) - base,
    };
  });
}
