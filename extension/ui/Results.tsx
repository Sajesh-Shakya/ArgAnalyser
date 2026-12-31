import { useEffect, useMemo, useState } from "react";
import { analyze, attributions, type Semantics } from "../solver";
import { findFlip } from "../solver/flip";
import type { Graph, Thread } from "../types";
import { AddArgument, ArgumentCard, type CardActions, type Row } from "./ArgumentCard";
import { addArgument, applyEdits, isEdited, NO_EDITS, setWeight, toggle, type Edits } from "./edits";
import { GraphView } from "./GraphView";
import { MapView } from "./MapView";
import { showOnPage } from "./onPage";
import { ancestors, branches, sides, tally, type Branch } from "./tree";
import { LABEL, Verdict } from "./Verdict";

export function Results(props: {
  thread: Thread;
  graph: Graph;
  initial: Edits;
  onEdits: (edits: Edits) => void;
  onSubDebate: (rootId: string) => void;
  onChangeClaim: () => void;
  onAgain: () => void;
}) {
  const { thread, onEdits } = props;
  const [edits, setEdits] = useState(props.initial);
  const [semantics, setSemantics] = useState<Semantics>("qe");
  const [view, setView] = useState<"graph" | "map" | "list">("graph");
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const [flipping, setFlipping] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => onEdits(edits), [edits, onEdits]);

  const graph = useMemo(() => applyEdits(props.graph, edits), [props.graph, edits]);
  const analysis = useMemo(() => analyze(graph, semantics), [graph, semantics]);
  const original = useMemo(() => analyze(props.graph, semantics), [props.graph, semantics]);
  const flip = useMemo(() => (flipping ? findFlip(graph, semantics) : null), [flipping, graph, semantics]);

  const rows = useMemo(() => {
    const comments = new Map(thread.comments.map((c) => [c.id, c]));
    const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
    const titles = new Map((graph.arguments ?? []).flatMap((a) => a.members.map((id) => [id, a.title])));
    const author = (id: string) => (nodes.get(id)?.kind === "user" ? "You" : comments.get(id)?.author);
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
        argument: titles.get(edge.from),
        point: graph.points?.[edge.from],
        others: (nodes.get(edge.from)!.members ?? []).slice(1).map((id) => {
          const c = comments.get(id)!;
          return { ...c, text: graph.points?.[id] ?? c.text };
        }),
      }))
      // Strongest first. Unanswered comments all tie, so the one that matters most leads.
      .sort((a, b) => b.strength - a.strength || Math.abs(b.removalImpact) - Math.abs(a.removalImpact));
  }, [graph, semantics, analysis, thread]);

  const top = useMemo(() => branches(rows, graph.claimId), [rows, graph.claimId]);
  const byId = new Map(rows.map((r) => [r.node.id, r]));
  const comments = new Map(thread.comments.map((c) => [c.id, c]));
  const claim = graph.nodes.find((n) => n.id === graph.claimId)!;
  const best = (polarity: "support" | "attack") =>
    top.find(({ row }) => row.edge.polarity === polarity && row.node.enabled)?.row;

  const select = (id: string | null) => {
    setSelected(id);
    if (id) setUnfolded((was) => new Set([...was, ...ancestors(graph, id)]));
  };
  const goTo = (id: string) => {
    setView("list");
    select(id);
  };
  const fold = (id: string) => setUnfolded((was) => {
    const next = new Set(was);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const unfoldArgument = (key: string) => setOpen((was) => {
    const next = new Set(was);
    if (!next.delete(key)) next.add(key);
    return next;
  });
  const commentOf = (id: string) => comments.get(id) ?? { author: "You", text: byId.get(id)?.node.text ?? "" };

  const actions: CardActions = {
    toggle: (id) => setEdits((e) => toggle(e, id)),
    weight: (id, w) => setEdits((e) => setWeight(e, id, w)),
    add: (to, polarity, text) => {
      setEdits((e) => addArgument(e, to, polarity, text));
      if (to !== graph.claimId) setUnfolded((was) => new Set([...was, to]));
    },
    subDebate: props.onSubDebate,
    show: (id) => {
      const merged = new Map(graph.nodes.map((n) => [n.id, n.members ?? [n.id]]));
      const marks = [...sides(graph)].flatMap(([m, side]) => merged.get(m)!.map((c) => ({ id: c, side })))
        .filter((m) => comments.has(m.id));
      setProblem("");
      showOnPage(thread, marks, id).catch((e) => setProblem(e instanceof Error ? e.message : String(e)));
    },
  };

  const render = ({ row, replies }: Branch) => {
    const { id } = row.node;
    return (
      <ArgumentCard key={id} row={row} selected={id === selected} actions={actions}>
        {replies.length > 0 && (
          <>
            <button className="fold" aria-expanded={unfolded.has(id)} onClick={() => fold(id)}>
              {unfolded.has(id) ? "Hide" : "Show"} {replies.length} {replies.length === 1 ? "reply" : "replies"}
            </button>
            {unfolded.has(id) && <ol className="arguments">{replies.map(render)}</ol>}
          </>
        )}
      </ArgumentCard>
    );
  };

  // A merged node speaks for several people, so it goes by its argument.
  const name = (id: string) => {
    const row = byId.get(id);
    return row?.argument && row.others.length ? `“${row.argument}” (${row.others.length + 1} comments)` : (row?.author ?? "unknown");
  };
  const { dropped } = props.graph;

  return (
    <>
      <blockquote className="claim"><mark>{claim.text}</mark></blockquote>
      <p className="under">
        <button className="link" onClick={props.onChangeClaim}>Change the claim</button>
        <button className="link" onClick={props.onAgain}>Analyze again</button>
      </p>

      <Verdict analysis={analysis} tally={tally(graph)} direct={top.map((b) => b.row)}
        selected={selected} onSelect={goTo} />

      {isEdited(edits) && (
        <p className="changed" role="status">
          {original.verdict === analysis.verdict
            ? "Your changes don't change the verdict."
            : `Your changes moved it from “${LABEL[original.verdict]}”.`}{" "}
          <button className="link" onClick={() => setEdits(NO_EDITS)}>Reset</button>
        </p>
      )}

      {analysis.verdict !== "not_enough_debate" && (
        <section className="flip">
          {!flipping ? (
            <button onClick={() => setFlipping(true)}>What would flip this?</button>
          ) : flip ? (
            <>
              <p>
                Ignore{" "}
                {flip.ignore.map((id, i) => (
                  <span key={id}>
                    {i > 0 && (i === flip.ignore.length - 1 ? " and " : ", ")}
                    <button className="link" onClick={() => goTo(id)}>{name(id)}</button>
                  </span>
                ))}{" "}
                and it becomes “{LABEL[flip.verdict]}”.
              </p>
              <div className="actions">
                <button onClick={() => {
                  setEdits((e) => flip.ignore.reduce(toggle, e));
                  setFlipping(false);
                }}>Try it</button>
                <button onClick={() => setFlipping(false)}>Close</button>
              </div>
            </>
          ) : (
            <p>Nothing simple: I found no set of up to six comments that changes the verdict.</p>
          )}
        </section>
      )}

      <section className="best">
        {(["support", "attack"] as const).map((polarity) => {
          const row = best(polarity);
          return row && (
            <button key={polarity} className={polarity} onClick={() => goTo(row.node.id)}>
              <strong>{polarity === "support" ? "Strongest for" : "Strongest against"}</strong>
              <span>{row.point ?? row.node.text}</span>
            </button>
          );
        })}
      </section>

      <div className="tabs" role="group" aria-label="View">
        <button aria-pressed={view === "graph"} onClick={() => setView("graph")}>Graph</button>
        <button aria-pressed={view === "map"} onClick={() => setView("map")}>Arguments</button>
        <button aria-pressed={view === "list"} onClick={() => setView("list")}>Comments</button>
      </div>

      {problem && <p className="error" role="alert">{problem}</p>}

      {view === "graph" ? (
        <GraphView graph={graph} semantics={semantics} open={open} onFold={unfoldArgument} onRead={goTo}
          comment={commentOf} />
      ) : view === "map" ? (
        <MapView graph={graph} semantics={semantics} open={open} onRead={goTo}
          onFold={unfoldArgument}
          comment={commentOf}
          onIgnore={(ids, ignore) => setEdits((e) => ids.reduce((now, id) => (now.off.has(id) === ignore ? now : toggle(now, id)), e))} />
      ) : (
        <ol className="arguments">{top.map(render)}</ol>
      )}

      <details>
        <summary>Add your own argument</summary>
        <AddArgument label="Your argument about the claim" onAdd={(p, text) => actions.add(graph.claimId, p, text)} />
      </details>

      {dropped.length > 0 && (
        <details>
          <summary>{dropped.length} comments left out as off topic</summary>
          <ul className="dropped">
            {dropped.map((d) => (
              <li key={d.id}><strong>{comments.get(d.id)?.author}</strong> {comments.get(d.id)?.text}</li>
            ))}
          </ul>
        </details>
      )}

      <details>
        <summary>Advanced</summary>
        <p>Claim strength <strong className="number">{analysis.claimStrength.toFixed(2)}</strong>. Above 0.67
          counts as supported, below 0.33 as rejected.</p>
        <label className="row">
          Scoring method
          <select value={semantics} onChange={(e) => setSemantics(e.target.value as Semantics)}>
            <option value="qe">Quadratic energy</option>
            <option value="dfquad">DF-QuAD</option>
          </select>
        </label>
        <p className="muted">Quadratic energy adds arguments up, so numbers count. DF-QuAD levels off, so
          one strong argument can match many.</p>
      </details>
      {analysis.semanticsDisagree && (
        <p className="notice">A close call: the other scoring method, under Advanced, gives a different verdict.</p>
      )}
    </>
  );
}
