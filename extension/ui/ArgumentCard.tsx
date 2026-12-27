import type { Edge, Node } from "../types";
import { AddArgument } from "./Results";

export type Row = {
  node: Node;
  edge: Edge;
  strength: number;
  grae: number;
  removalImpact: number;
  author: string;
  target: string;
  fromThread: boolean;
};

const signed = (x: number) => (Math.abs(x) < 0.0005 ? "no change" : `${x > 0 ? "+" : "−"}${Math.abs(x).toFixed(3)}`);

export function ArgumentCard(props: {
  row: Row;
  onToggle: () => void;
  onWeight: (w: number) => void;
  onAdd: (polarity: "support" | "attack", text: string) => void;
  onSubDebate: () => void;
}) {
  const { node, edge, strength, removalImpact, grae, author, target, fromThread } = props.row;
  const others = (node.members?.length ?? 1) - 1;
  return (
    <li className={`argument ${edge.polarity}${node.enabled ? "" : " off"}`}>
      <p className="who">
        <strong>{author}</strong> {edge.polarity === "support" ? "supports" : "attacks"} {target}
        <span className="strength" title="Strength after replies">{strength.toFixed(2)}</span>
      </p>
      <p className="text">{node.text}</p>
      {others > 0 && <p className="muted">{others} more made the same point; counted once.</p>}
      <p className="muted" title={edge.rationale}>
        {node.enabled ? `Without it, the claim: ${signed(removalImpact)}` : "Switched off"}
      </p>
      <details>
        <summary>Contest</summary>
        <label className="row">
          <input type="checkbox" checked={node.enabled} onChange={props.onToggle} /> Count this comment
        </label>
        <label className="row">
          Weight
          <input type="range" min={0} max={1} step={0.05} value={edge.w}
            onChange={(e) => props.onWeight(Number(e.target.value))} />
          {edge.w.toFixed(2)}
        </label>
        <p className="muted">Why this link: {edge.rationale}</p>
        <p className="muted">Sensitivity of the claim to this weight: {grae.toFixed(3)}</p>
        <AddArgument label="Reply to this" onAdd={props.onAdd} />
        {fromThread && <button onClick={props.onSubDebate}>Analyze the replies to this</button>}
      </details>
    </li>
  );
}
