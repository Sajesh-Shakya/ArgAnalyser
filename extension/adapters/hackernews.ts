import type { Comment, Thread } from "../types";
import type { Adapter } from "./types";

const MAX_COMMENTS = 150;

type Item = {
  id: number;
  author: string | null;
  text: string | null;
  title: string | null;
  created_at?: string;
  children: Item[];
};

const itemId = (url: string): string | null => {
  if (!URL.canParse(url)) return null;
  const { protocol, hostname, pathname, searchParams } = new URL(url);
  const id = searchParams.get("id");
  const onSite = protocol === "https:" && hostname === "news.ycombinator.com" && pathname === "/item";
  return onSite && id && /^\d+$/.test(id) ? id : null;
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Hacker News comment HTML to plain text. The result is only ever rendered as text. */
function plainText(html: string): string {
  return html
    .replace(/<p>/g, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
      if (name[0] !== "#") return ENTITIES[name] ?? whole;
      const code = name[1] === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    })
    .trim();
}

/** Breadth first, so that cutting at the cap never removes a kept comment's parent. */
function flatten(root: Item): Comment[] {
  const comments: Comment[] = [];
  const queue: [Item, string | null][] = root.children.map((c) => [c, null]);
  for (const [item, parentId] of queue) {
    const text = item.text ? plainText(item.text) : "";
    const id = String(item.id);
    if (text) {
      comments.push({ id, parentId, author: item.author ?? "unknown", text, createdAt: item.created_at });
    }
    // Replies to a deleted comment hang from its parent.
    for (const child of item.children) queue.push([child, text ? id : parentId]);
  }
  return comments;
}

export const hackernews: Adapter = {
  matches: (url) => itemId(url) !== null,

  selector: (id) => `tr.comtr[id="${CSS.escape(id)}"] td.default`,

  async getThread(page): Promise<Thread> {
    const reply = await page.fetch(`https://hn.algolia.com/api/v1/items/${itemId(page.url)}`);
    if (!reply.ok) throw new Error(`Hacker News data could not be loaded (HTTP ${reply.status}).`);
    const item = (await reply.json()) as Item;
    const comments = flatten(item);
    return {
      source: "hackernews",
      url: page.url,
      title: item.title ?? `Comment by ${item.author ?? "unknown"}`,
      body: item.text ? plainText(item.text).slice(0, 20000) : undefined,
      comments: comments.slice(0, MAX_COMMENTS),
      truncated: comments.length > MAX_COMMENTS,
    };
  },
};
