// Graph JSON on stdin -> what the extension's solver makes of it (used by score.py).
import { readFileSync } from "node:fs";
import { analyze } from "../../extension/solver/index.ts";

const graph = JSON.parse(readFileSync(0, "utf8"));
const out = Object.fromEntries(
  (["qe", "dfquad"] as const).map((semantics) => {
    const { verdict, claimStrength } = analyze(graph, semantics);
    return [semantics, { verdict, claimStrength }];
  }),
);
console.log(JSON.stringify(out));
