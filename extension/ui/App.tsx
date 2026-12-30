import { useCallback, useEffect, useRef, useState } from "react";
import { browser } from "wxt/browser";
import { adapterFor } from "../adapters";
import type { Graph, Thread } from "../types";
import { analyzeThread, proposeClaim } from "./api";
import { NO_EDITS, type Edits } from "./edits";
import { activePage } from "./page";
import { Results } from "./Results";
import { load, pageKey, recent, save, type Recent } from "./saved";

type Draft = { thread: Thread; rootId: string | null; claim: string };
type Shown = { thread: Thread; graph: Graph; run: number; whole: boolean };
type Job = { step: number; comments?: number };

const STEPS = ["Fetch the comments", "Find the claim", "Weigh each comment"];

export function App() {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState("");
  const [here, setHere] = useState<string | null>(null);
  const stop = useRef<AbortController | null>(null);
  // Analysis started while the claim is still being read, reused if it is not edited.
  const early = useRef<{ claim: string; graph: Promise<Graph>; control: AbortController } | null>(null);

  // The user's changes, kept here so they outlast Results being taken down and put back.
  const edits = useRef<Edits>(NO_EDITS);

  const [past, setPast] = useState<Recent[]>([]);
  const home = !shown && !draft && !job;
  useEffect(() => {
    if (home) recent().then(setPast).catch(() => {});
  }, [home]);

  const dropEarly = () => {
    early.current?.control.abort();
    early.current = null;
  };

  const openSaved = useCallback(async (url: string) => {
    const saved = await load(url).catch(() => null);
    if (saved) {
      edits.current = saved.edits;
      setShown({ thread: saved.thread, graph: saved.graph, run: Date.now(), whole: true });
    }
    return !!saved;
  }, []);

  useEffect(() => {
    const look = async () => setHere((await activePage())?.url ?? null);
    activePage().then((page) => {
      setHere(page?.url ?? null);
      if (page) openSaved(page.url);
    });
    browser.tabs.onActivated.addListener(look);
    browser.tabs.onUpdated.addListener(look);
    return () => {
      browser.tabs.onActivated.removeListener(look);
      browser.tabs.onUpdated.removeListener(look);
    };
  }, [openSaved]);

  async function run(first: Job, work: (signal: AbortSignal) => Promise<void>) {
    stop.current?.abort();
    const control = (stop.current = new AbortController());
    setJob(first);
    setError("");
    try {
      await work(control.signal);
    } catch (e) {
      if (!control.signal.aborted) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (stop.current === control) setJob(null);
    }
  }

  const cancel = () => {
    stop.current?.abort();
    dropEarly();
    setJob(null);
  };

  async function propose(thread: Thread, rootId: string | null, signal: AbortSignal) {
    dropEarly();
    setJob({ step: 1, comments: thread.comments.length });
    const claim = await proposeClaim(thread, rootId, fetch, signal);
    if (signal.aborted) return;
    const control = new AbortController();
    const graph = analyzeThread(thread, claim, rootId, fetch, control.signal);
    graph.catch(() => {}); // reported when the user asks for the result
    early.current = { claim, graph, control };
    setDraft({ thread, rootId, claim });
  }

  const start = () =>
    run({ step: 0 }, async (signal) => {
      const page = await activePage();
      const adapter = page && adapterFor(page.url);
      if (!page || !adapter) {
        throw new Error("Open a Hacker News comment page (news.ycombinator.com/item?id=…), then try again.");
      }
      const thread = await adapter.getThread(page);
      if (signal.aborted) return;
      if (thread.comments.length === 0) {
        throw new Error("This thread has no comments yet, so there is no debate to analyze.");
      }
      await propose(thread, null, signal);
    });

  const analyze = ({ thread, rootId }: Draft, text: string) =>
    run({ step: 2, comments: thread.comments.length }, async (signal) => {
      const claim = text.trim();
      if (early.current?.claim !== claim) dropEarly();
      const ready = early.current;
      early.current = null;
      signal.addEventListener("abort", () => ready?.control.abort());
      const graph = await (ready?.graph ?? analyzeThread(thread, claim, rootId, fetch, signal));
      if (signal.aborted) return;
      edits.current = NO_EDITS;
      setShown({ thread, graph, run: Date.now(), whole: rootId === null });
      setDraft(null);
    });

  const keep = useCallback((latest: Edits) => {
    edits.current = latest;
    if (shown?.whole) save({ thread: shown.thread, graph: shown.graph, edits: latest }).catch(() => {});
  }, [shown]);

  const thread = draft?.thread ?? shown?.thread;
  const elsewhere = !job && !draft && shown?.thread.url && here && adapterFor(here)
    && pageKey(here) !== pageKey(shown.thread.url);

  return (
    <main>
      {thread && <h1>{thread.title}</h1>}

      {error && <p className="error" role="alert">{error}</p>}
      {job && <Progress job={job} onCancel={cancel} />}

      {elsewhere && (
        <div className="elsewhere">
          <p>You've moved to another thread.</p>
          <button className="primary" onClick={async () => { if (!(await openSaved(here))) start(); }}>
            Analyze this one
          </button>
        </div>
      )}

      {thread?.truncated && (
        <p className="notice">Part of this thread is missing: only {thread.comments.length} comments were read.</p>
      )}

      {!thread && !job && (
        <section className="welcome">
          <h2>See which arguments are still standing</h2>
          <p>Open a Hacker News discussion, then press Analyze. You'll get the claim people are arguing
            about, who backs it, who disputes it, and what survives the replies.</p>
          <button className="primary" onClick={start}>Analyze</button>
          {past.length > 0 && (
            <>
              <h3>Your recent threads</h3>
              <ul className="sources">
                {past.map((p) => (
                  <li key={p.url}>
                    <button onClick={() => { setError(""); openSaved(p.url); }}>
                      <strong>{p.title}</strong>
                      <span>{ago(p.at)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {draft && !job && (
        <ClaimForm
          key={`${draft.rootId}:${draft.claim}`}
          draft={draft}
          onRoot={(rootId) => run({ step: 1 }, (signal) => propose(draft.thread, rootId, signal))}
          onSubmit={(claim) => analyze(draft, claim)}
          onBack={shown ? () => { dropEarly(); setDraft(null); } : undefined}
        />
      )}

      {shown && !draft && !job && (
        <button className="link" onClick={() => setShown(null)}>All threads</button>
      )}

      {shown && !draft && !job && (
        <Results
          key={shown.run}
          thread={shown.thread}
          graph={shown.graph}
          initial={edits.current}
          onEdits={keep}
          onSubDebate={(rootId) => run({ step: 1 }, (signal) => propose(shown.thread, rootId, signal))}
          onChangeClaim={() => setDraft({
            thread: shown.thread, rootId: null,
            claim: shown.graph.nodes.find((n) => n.id === shown.graph.claimId)!.text,
          })}
          onAgain={start}
        />
      )}
    </main>
  );
}

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

function ago(at: number): string {
  const minutes = Math.round((at - Date.now()) / 60000);
  if (minutes > -60) return relative.format(minutes, "minute");
  if (minutes > -1440) return relative.format(Math.round(minutes / 60), "hour");
  return relative.format(Math.round(minutes / 1440), "day");
}

function Progress({ job, onCancel }: { job: Job; onCancel: () => void }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <section className="progress">
      <ol role="status">
        {STEPS.map((label, i) => (
          <li key={label} className={i < job.step ? "done" : i === job.step ? "now" : ""}
            aria-current={i === job.step ? "step" : undefined}>
            {label}{i === 2 && job.comments ? ` (${job.comments})` : ""}
          </li>
        ))}
      </ol>
      <p className="muted"><span className="number">{seconds}</span> s</p>
      <button onClick={onCancel}>Cancel</button>
    </section>
  );
}

function ClaimForm(props: {
  draft: Draft;
  onRoot: (rootId: string | null) => void;
  onSubmit: (claim: string) => void;
  onBack?: () => void;
}) {
  const { thread, rootId } = props.draft;
  const [claim, setClaim] = useState(props.draft.claim);
  const byId = new Map(thread.comments.map((c) => [c.id, c]));
  const depth = (id: string): number => {
    const parent = byId.get(id)?.parentId;
    return parent ? 1 + depth(parent) : 0;
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); props.onSubmit(claim); }}>
      <label htmlFor="claim">Is this what people are arguing about?</label>
      <textarea id="claim" className="claim" rows={4} value={claim} maxLength={2000}
        onChange={(e) => setClaim(e.target.value)} />
      <div className="actions">
        <button className="primary" type="submit" disabled={!claim.trim()}>Analyze this claim</button>
        {props.onBack && <button type="button" onClick={props.onBack}>Back to results</button>}
      </div>
      <details open={rootId !== null}>
        <summary>Only look at part of the thread</summary>
        <label htmlFor="root">Start from</label>
        <select id="root" value={rootId ?? ""} onChange={(e) => props.onRoot(e.target.value || null)}>
          <option value="">The whole thread</option>
          {thread.comments.map((c) => (
            <option key={c.id} value={c.id}>
              {"\u00a0\u00a0".repeat(depth(c.id))}{c.author}: {c.text.slice(0, 60)}
            </option>
          ))}
        </select>
      </details>
    </form>
  );
}
