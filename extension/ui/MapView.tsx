import { useMemo, useState } from "react";
import type { Graph } from "../types";
import { argumentMap, type Block } from "./argumentMap";

const FIRST = 3; // comments shown before "Show more"
const count = (n: number) => `${n} ${n === 1 ? "comment" : "comments"}`;

type Props = {
  graph: Graph;
  comment: (id: string) => { author: string; text: string };
  open: ReadonlySet<string>;
  onFold: (key: string) => void;
  onRead: (nodeId: string) => void;
  onIgnore: (nodeIds: string[], ignore: boolean) => void;
};

/** One collapsed list of general arguments. Opening one shows the other side and who said it. */
export function MapView(props: Props) {
  const points = useMemo(() => argumentMap(props.graph), [props.graph]);
  return (
    <ul className="points">
      {points.map((p) => <Argument key={p.key} {...props} block={p} answers={p.answers} />)}
    </ul>
  );
}

function Argument(props: Props & { block: Block; answers?: Block[] }) {
  const { block, answers = [], graph } = props;
  const [all, setAll] = useState(false);
  const open = props.open.has(block.key);
  const enabled = new Map(graph.nodes.map((n) => [n.id, n.enabled]));
  const off = block.nodes.every((id) => !enabled.get(id));
  const nodeOf = new Map(graph.nodes.flatMap((n) => (n.members ?? [n.id]).map((id) => [id, n.id])));
  const shown = all ? block.comments : block.comments.slice(0, FIRST);
  return (
    <li className={`point ${block.side} ${block.kind}${off ? " off" : ""}`}>
      <button className="head" aria-expanded={open} onClick={() => props.onFold(block.key)}>
        <span className="title">{block.title}</span>
        <small>
          <b>{block.side === "for" ? "For" : "Against"}</b>
          <span>{off ? "Ignored" : count(block.comments.length)}</span>
          {answers.length > 0 && <span>{answers.length} opposing</span>}
        </small>
      </button>
      {open && (
        <div className="body">
          {answers.length > 0 && (
            <ul className="points">{answers.map((a) => <Argument key={a.key} {...props} block={a} answers={[]} />)}</ul>
          )}
          <ul className="sources">
            {shown.map((id) => (
              <li key={id}>
                <button onClick={() => props.onRead(nodeOf.get(id)!)}>
                  <strong>{props.comment(id).author}</strong>
                  <span>{props.comment(id).text}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="actions">
            {shown.length < block.comments.length && (
              <button className="link" onClick={() => setAll(true)}>Show {block.comments.length - shown.length} more</button>
            )}
            <button className="link" aria-pressed={off} onClick={() => props.onIgnore(block.nodes, !off)}>
              {off ? "Count it again" : "Ignore"}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
