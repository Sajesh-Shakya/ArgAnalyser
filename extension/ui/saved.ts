import { browser } from "wxt/browser";
import type { Graph, Thread } from "../types";
import type { Edits } from "./edits";

export type Saved = { thread: Thread; graph: Graph; edits: Edits };
type Stored = { at: number; thread: Thread; graph: Graph;
  edits: { off: string[]; weights: [string, number][]; added: Edits["added"] } };

const PREFIX = "analysis:";
const KEEP = 20;

/** The page without its fragment, so that jumping to a comment keeps the same analysis. */
export const pageKey = (url: string) => url.split("#")[0];

export async function load(url: string): Promise<Saved | null> {
  const key = PREFIX + pageKey(url);
  const stored = (await browser.storage.local.get(key))[key] as Stored | undefined;
  if (!stored) return null;
  const { off, weights, added } = stored.edits;
  return { thread: stored.thread, graph: stored.graph,
    edits: { off: new Set(off), weights: new Map(weights), added } };
}

export type Recent = { url: string; title: string; at: number };

async function everything(): Promise<[string, Stored][]> {
  const all = Object.entries(await browser.storage.local.get(null)) as [string, Stored][];
  return all.filter(([key]) => key.startsWith(PREFIX)).sort((a, b) => b[1].at - a[1].at);
}

/** The saved analyses, newest first. */
export async function recent(): Promise<Recent[]> {
  return (await everything()).map(([key, { thread, at }]) =>
    ({ url: key.slice(PREFIX.length), title: thread.title, at }));
}

export async function save({ thread, graph, edits }: Saved): Promise<void> {
  if (!thread.url) return;
  const stored: Stored = { at: Date.now(), thread, graph,
    edits: { off: [...edits.off], weights: [...edits.weights], added: edits.added } };
  await browser.storage.local.set({ [PREFIX + pageKey(thread.url)]: stored });

  const old = (await everything()).slice(KEEP);
  if (old.length) await browser.storage.local.remove(old.map(([key]) => key));
}
