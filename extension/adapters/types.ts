import type { Thread } from "../types";

/** What an adapter may read from the page the user has open. */
export type Page = {
  url: string;
  /** The page's current HTML, for sites with no public API. */
  html: () => Promise<string>;
  fetch: typeof fetch;
};

export type Adapter = {
  matches: (url: string) => boolean;
  getThread: (page: Page) => Promise<Thread>;
  /** CSS selector for a comment on the site's page. */
  selector: (commentId: string) => string;
};
