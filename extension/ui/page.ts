import { browser } from "wxt/browser";
import type { Page } from "../adapters/types";

/** The tab the user is looking at, as adapters see it. */
export async function activePage(): Promise<Page | null> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url) return null;
  return {
    url: tab.url,
    fetch: (...args) => fetch(...args),
    html: async () => {
      const [frame] = await browser.scripting.executeScript({
        target: { tabId: tab.id! },
        func: () => document.documentElement.outerHTML,
      });
      return String(frame?.result ?? "");
    },
  };
}
