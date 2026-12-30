import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Comment, Edge, Node } from "../types";

export type Row = {
  node: Node;
  edge: Edge;
  strength: number;
  grae: number;
  removalImpact: number;
  author: string;
  target: string;
  fromThread: boolean;
  /** The general argument it makes, if it was grouped, and who else made it here. */
  point?: string;
  others: Comment[];
};

export type CardActions = {
  toggle: (id: string) => void;
  weight: (id: string, w: number) => void;
  add: (to: string, polarity: Edge["polarity"], text: string) => void;
  subDebate: (id: string) => void;
  show: (id: string) => void;
};

const LONG = 220;

/** Every comment starts at 0.5; replies move it from there. */
const standing = (strength: number) =>
  strength > 0.55 ? "Strengthened by replies" : strength < 0.45 ? "Weakened by replies" : "";

export function ArgumentCard(props: {
  row: Row;
  selected: boolean;
  actions: CardActions;
  children?: ReactNode;
}) {
  const { node, edge, strength, removalImpact, grae, author, target, fromThread, point, others } = props.row;
  const { actions } = props;
  const [open, setOpen] = useState(false);
  const [replying, setReplying] = useState(false);
  const card = useRef<HTMLElement>(null);
  const long = node.text.length > LONG || node.text.split("\n").length > 4;

  useEffect(() => {
    if (!props.selected) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    card.current?.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" });
  }, [props.selected]);

  return (
    <li>
      <article ref={card} className={`argument ${edge.polarity}${node.enabled ? "" : " off"}${props.selected ? " selected" : ""}`}>
        <p className="who">
          <strong>{author}</strong>{" "}
          <span className="does">{edge.polarity === "support" ? "backs" : "disputes"}</span> {target}
        </p>
        {point && <p className="point">{point}</p>}
        <p className={`text${long && !open ? " short" : ""}`}>{node.text}</p>
        {long && (
          <button className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Show less" : "Show all"}
          </button>
        )}
        {standing(strength) && <p className="muted">{standing(strength)}</p>}
        {others.length > 0 && (
          <details>
            <summary>{others.length} more made the same argument</summary>
            <ul className="sources">
              {others.map((c) => (
                <li key={c.id}>
                  <button onClick={() => actions.show(c.id)} title="Show on page">
                    <strong>{c.author}</strong><span>{c.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
        <div className="actions">
          {fromThread && <button onClick={() => actions.show(node.id)}>Show on page</button>}
          <button aria-pressed={!node.enabled} onClick={() => actions.toggle(node.id)}>
            {node.enabled ? "Ignore" : "Ignored"}
          </button>
          <button aria-expanded={replying} onClick={() => setReplying(!replying)}>Reply</button>
        </div>
        {replying && (
          <AddArgument label={`Your reply to ${author}`}
            onAdd={(polarity, text) => { actions.add(node.id, polarity, text); setReplying(false); }} />
        )}
        <details>
          <summary>Details</summary>
          <p className="muted">Why it's linked: {edge.rationale}</p>
          <label className="row">
            Relevance
            <input type="range" min={0} max={1} step={0.05} value={edge.w}
              onChange={(e) => actions.weight(node.id, Number(e.target.value))} />
            <span className="number">{edge.w.toFixed(2)}</span>
          </label>
          <dl>
            <dt>Strength after replies</dt><dd>{strength.toFixed(2)}</dd>
            <dt>Claim without it</dt><dd>{signed(removalImpact)}</dd>
            <dt>Sensitivity to relevance</dt><dd>{grae.toFixed(3)}</dd>
          </dl>
          {fromThread && (
            <button onClick={() => actions.subDebate(node.id)}>Analyze the replies to this</button>
          )}
        </details>
      </article>
      {props.children}
    </li>
  );
}

const signed = (x: number) => (Math.abs(x) < 0.0005 ? "no change" : `${x > 0 ? "+" : "−"}${Math.abs(x).toFixed(3)}`);

export function AddArgument(props: {
  label: string;
  onAdd: (polarity: Edge["polarity"], text: string) => void;
}) {
  const [body, setBody] = useState("");
  const submit = (polarity: Edge["polarity"]) => {
    props.onAdd(polarity, body.trim());
    setBody("");
  };
  return (
    <div className="add">
      <textarea rows={2} aria-label={props.label} placeholder={props.label} value={body}
        onChange={(e) => setBody(e.target.value)} />
      <div className="actions">
        <button disabled={!body.trim()} onClick={() => submit("support")}>Add as backing</button>
        <button disabled={!body.trim()} onClick={() => submit("attack")}>Add as dispute</button>
      </div>
    </div>
  );
}
