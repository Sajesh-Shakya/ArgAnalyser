import { useState } from "react";
import { adapterFor } from "../adapters";
import type { Graph, Thread } from "../types";
import { analyzeThread, proposeClaim } from "./api";
import { activePage } from "./page";
import { Results } from "./Results";

type Stage =
  | { name: "start" }
  | { name: "claim"; thread: Thread; rootId: string | null; claim: string }
  | { name: "results"; thread: Thread; graph: Graph; run: number };

export function App() {
  const [stage, setStage] = useState<Stage>({ name: "start" });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function task(label: string, work: () => Promise<void>) {
    setBusy(label);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  }

  const propose = (thread: Thread, rootId: string | null) =>
    task("Reading the thread", async () => {
      const claim = await proposeClaim(thread, rootId);
      setStage({ name: "claim", thread, rootId, claim });
    });

  const start = () =>
    task("Fetching comments", async () => {
      setStage({ name: "start" });
      const page = await activePage();
      const adapter = page && adapterFor(page.url);
      if (!page || !adapter) {
        throw new Error("Open a Hacker News comment page (news.ycombinator.com/item?id=…), then try again.");
      }
      const thread = await adapter.getThread(page);
      if (thread.comments.length === 0) {
        throw new Error("This thread has no comments yet, so there is no debate to analyze.");
      }
      setBusy("Suggesting the claim");
      const claim = await proposeClaim(thread, null);
      setStage({ name: "claim", thread, rootId: null, claim });
    });

  const analyze = (thread: Thread, rootId: string | null, claim: string) =>
    task(`Reading ${thread.comments.length} comments. This can take a minute`, async () => {
      const graph = await analyzeThread(thread, claim.trim(), rootId);
      setStage({ name: "results", thread, graph, run: Date.now() });
    });

  return (
    <main>
      <header>
        <h1>{stage.name === "start" ? "Thread argument analyzer" : stage.thread.title}</h1>
        <button className={stage.name === "start" ? "primary" : ""} onClick={start} disabled={!!busy}>
          {stage.name === "start" ? "Analyze" : "Analyze current page"}
        </button>
      </header>

      {busy && <p className="status" role="status">{busy}…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {stage.name !== "start" && stage.thread.truncated && (
        <p className="notice">
          Part of this thread is missing: only {stage.thread.comments.length} comments were read.
        </p>
      )}

      {stage.name === "start" && !busy && !error && (
        <p className="muted">
          Open a discussion thread and press Analyze to see which arguments are still standing.
        </p>
      )}

      {stage.name === "claim" && (
        <ClaimForm
          key={stage.rootId ?? ""}
          thread={stage.thread}
          rootId={stage.rootId}
          proposed={stage.claim}
          busy={!!busy}
          onRoot={(rootId) => propose(stage.thread, rootId)}
          onSubmit={(claim) => analyze(stage.thread, stage.rootId, claim)}
        />
      )}

      {stage.name === "results" && (
        <Results
          key={stage.run}
          thread={stage.thread}
          graph={stage.graph}
          onSubDebate={(rootId) => propose(stage.thread, rootId)}
          onChangeClaim={() =>
            setStage({
              name: "claim",
              thread: stage.thread,
              rootId: null,
              claim: stage.graph.nodes.find((n) => n.id === stage.graph.claimId)!.text,
            })
          }
        />
      )}
    </main>
  );
}

function ClaimForm(props: {
  thread: Thread;
  rootId: string | null;
  proposed: string;
  busy: boolean;
  onRoot: (rootId: string | null) => void;
  onSubmit: (claim: string) => void;
}) {
  const [claim, setClaim] = useState(props.proposed);
  const byId = new Map(props.thread.comments.map((c) => [c.id, c]));
  const depth = (id: string): number => {
    const parent = byId.get(id)?.parentId;
    return parent ? 1 + depth(parent) : 0;
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        props.onSubmit(claim);
      }}
    >
      <label htmlFor="claim">Claim being debated. Edit it if this isn't what people are arguing about.</label>
      <textarea id="claim" className="claim" rows={3} value={claim} maxLength={2000}
        onChange={(e) => setClaim(e.target.value)} />

      <label htmlFor="root">Start from</label>
      <select id="root" value={props.rootId ?? ""} disabled={props.busy}
        onChange={(e) => props.onRoot(e.target.value || null)}>
        <option value="">The whole thread</option>
        {props.thread.comments.map((c) => (
          <option key={c.id} value={c.id}>
            {"\u00a0\u00a0".repeat(depth(c.id))}
            {c.author}: {c.text.slice(0, 60)}
          </option>
        ))}
      </select>

      <button className="primary" type="submit" disabled={props.busy || !claim.trim()}>
        Analyze this claim
      </button>
    </form>
  );
}
