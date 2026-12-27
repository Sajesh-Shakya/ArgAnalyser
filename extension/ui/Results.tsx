import { useMemo, useState } from "react";
import { analyze, attributions, type Semantics } from "../solver";
import type { Graph, Thread } from "../types";
import { ArgumentCard, type Row } from "./ArgumentCard";
import { addArgument, applyEdits, isEdited, NO_EDITS, setWeight, toggle, type Edits } from "./edits";
import { GraphView } from "./GraphView";
import { LABEL, Verdict } from "./Verdict";

export function Results(props: {
  thread: Thread;
  graph: Graph;
  onSubDebate: (rootId: string) => void;
  onChangeClaim: () => void;
}) {
  const [edits, setEdits] = useState<Edits>(NO_EDITS);
  const [semantics, setSemantics] = useState<Semantics>("qe");
  const [view, setView] = useState<"list" | "graph">("list");
  const [selected, setSelected] = useState<string | null>(null);

  const graph = useMemo(() => applyEdits(props.graph, edits), [props.graph, edits]);
  const analysis = useMemo(() => analyze(graph, semantics), [graph, semantics]);
  const original = useMemo(() => analyze(props.graph, semantics), [props.graph, semantics]);

  const rows = useMemo(() => {
    const comments = new Map(props.thread.comments.map((c) => [c.id, c]));
    const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
    const author = (id: string) => (nodes.get(id)?.kind === "user" ? "you" : comments.get(id)?.author);
    return attributions(graph, semantics)
      .map(({ edge, grae, removalImpact }): Row => ({
        node: nodes.get(edge.from)!,
        edge,
        grae,
        removalImpact,
        strength: analysis.strengths.get(edge.from)!,
        author: author(edge.from) ?? "unknown",
        target: edge.to === graph.claimId ? "the claim" : (author(edge.to) ?? "unknown"),
        fromThread: comments.has(edge.from),
      }))
      // Strongest first. Unanswered comments all tie, so the one that matters most leads.
      .sort((a, b) => b.strength - a.strength || Math.abs(b.removalImpact) - Math.abs(a.removalImpact));
  }, [graph, semantics, analysis, props.thread]);

  const claim = graph.nodes.find((n) => n.id === graph.claimId)!;
  const dropped = props.graph.dropped;
  const text = new Map(props.thread.comments.map((c) => [c.id, c]));
  const add = (to: string) => (polarity: "support" | "attack", body: string) =>
    setEdits((e) => addArgument(e, to, polarity, body));
  const card = (row: Row) => (
    <ArgumentCard
      key={row.node.id}
      row={row}
      onToggle={() => setEdits((e) => toggle(e, row.node.id))}
      onWeight={(w) => setEdits((e) => setWeight(e, row.node.id, w))}
      onAdd={add(row.node.id)}
      onSubDebate={() => props.onSubDebate(row.node.id)}
    />
  );
  const chosen = rows.find((r) => r.node.id === selected);

  return (
    <>
      <blockquote className="claim">{claim.text}</blockquote>
      <button className="link" onClick={props.onChangeClaim}>Change the claim</button>

      <Verdict analysis={analysis} />

      {isEdited(edits) && (
        <p className="changed" role="status">
          With your changes. The thread as analyzed: {LABEL[original.verdict]} (
          {original.claimStrength.toFixed(2)}), now {LABEL[analysis.verdict]} (
          {analysis.claimStrength.toFixed(2)}).{" "}
          <button className="link" onClick={() => setEdits(NO_EDITS)}>Reset</button>
        </p>
      )}

      <AddArgument label="Add an argument about the claim" onAdd={add(graph.claimId)} />

      <div className="toolbar">
        <div role="group" aria-label="View">
          <button aria-pressed={view === "list"} onClick={() => setView("list")}>Arguments</button>
          <button aria-pressed={view === "graph"} onClick={() => setView("graph")}>Graph</button>
        </div>
        <label>
          Scoring{" "}
          <select value={semantics} onChange={(e) => setSemantics(e.target.value as Semantics)}>
            <option value="qe">Quadratic energy</option>
            <option value="dfquad">DF-QuAD</option>
          </select>
        </label>
      </div>

      {view === "graph" ? (
        <>
          <GraphView graph={graph} strengths={analysis.strengths} selected={selected} onSelect={setSelected} />
          {chosen ? <ol className="arguments">{card(chosen)}</ol> : <p className="muted">Select a comment to inspect it.</p>}
        </>
      ) : (
        <ol className="arguments">{rows.map(card)}</ol>
      )}

      {dropped.length > 0 && (
        <details>
          <summary>{dropped.length} comments left out as off topic</summary>
          <ul>
            {dropped.map((d) => (
              <li key={d.id}>
                <strong>{text.get(d.id)?.author}</strong> {text.get(d.id)?.text}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

export function AddArgument(props: {
  label: string;
  onAdd: (polarity: "support" | "attack", text: string) => void;
}) {
  const [body, setBody] = useState("");
  const submit = (polarity: "support" | "attack") => {
    props.onAdd(polarity, body.trim());
    setBody("");
  };
  return (
    <details className="add">
      <summary>{props.label}</summary>
      <textarea rows={2} aria-label={props.label} value={body} onChange={(e) => setBody(e.target.value)} />
      <button disabled={!body.trim()} onClick={() => submit("support")}>Add as support</button>
      <button disabled={!body.trim()} onClick={() => submit("attack")}>Add as attack</button>
    </details>
  );
}
