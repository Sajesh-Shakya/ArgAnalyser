import { browser } from "wxt/browser";
import { adapterFor } from "../adapters";
import type { Thread } from "../types";
import { pageKey } from "./saved";

export type Mark = { id: string; side: "for" | "against" };

/** Colour the analysed comments on the page itself and scroll to one of them. */
export async function showOnPage(thread: Thread, marks: Mark[], id: string): Promise<void> {
  const url = thread.url!;
  const adapter = adapterFor(url);
  if (!adapter) throw new Error("This page can't be marked.");
  const active = await browser.tabs.query({ active: true, currentWindow: true });
  const open = active.concat(await browser.tabs.query({ currentWindow: true }));
  let tab = open.find((t) => t.url && pageKey(t.url) === pageKey(url));
  if (tab) await browser.tabs.update(tab.id!, { active: true });
  else {
    tab = await browser.tabs.create({ url });
    await loaded(tab.id!);
  }
  const [result] = await browser.scripting.executeScript({
    target: { tabId: tab.id! },
    func: mark,
    args: [marks.map((m) => ({ selector: adapter.selector(m.id), side: m.side })), adapter.selector(id)],
  });
  if (!result?.result) {
    throw new Error("That comment isn't visible on the page. It may be collapsed, or on a later page.");
  }
}

function loaded(tabId: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      browser.tabs.onUpdated.removeListener(listener);
      resolve();
    };
    const listener = (id: number, change: { status?: string }) => {
      if (id === tabId && change.status === "complete") done();
    };
    const timer = setTimeout(done, 15000);
    browser.tabs.onUpdated.addListener(listener);
  });
}

/** Runs inside the page, so it can use nothing from this file. */
function mark(marks: { selector: string; side: "for" | "against" }[], chosen: string): boolean {
  const colour = { for: "#0b7a75", against: "#c2315b" };
  for (const { selector, side } of marks) {
    const element = document.querySelector<HTMLElement>(selector);
    if (element) element.style.boxShadow = `-3px 0 0 ${colour[side]}`;
  }
  const target = document.querySelector<HTMLElement>(chosen);
  if (!target || target.getClientRects().length === 0) return false;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
  target.animate([{ backgroundColor: "#ffd84d" }, { backgroundColor: "#ffd84d", offset: 0.6 },
    { backgroundColor: "transparent" }], { duration: 2500 });
  return true;
}
