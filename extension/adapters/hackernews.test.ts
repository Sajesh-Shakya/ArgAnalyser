import { describe, expect, it } from "vitest";
import { adapterFor } from "./index";
import type { Page } from "./types";

const item = (id: number, children: object[] = [], over: object = {}) => ({
  id, author: `u${id}`, text: `text ${id}`, children, title: null, type: "comment", ...over,
});
const page = (url: string, body: unknown, status = 200): Page & { asked: string[] } => {
  const asked: string[] = [];
  return {
    url,
    asked,
    html: async () => "",
    fetch: (async (u: string) => {
      asked.push(u);
      return new Response(JSON.stringify(body), { status });
    }) as typeof fetch,
  };
};
const URL_ = "https://news.ycombinator.com/item?id=1";
const read = (p: Page) => adapterFor(p.url)!.getThread(p);

describe("Hacker News adapter", () => {
  it("matches only item pages", () => {
    expect(adapterFor(URL_)).toBeDefined();
    for (const other of [
      "https://news.ycombinator.com/news",
      "https://news.ycombinator.com/item?id=abc",
      "https://evil.example/news.ycombinator.com/item?id=1",
      "http://news.ycombinator.com.evil.example/item?id=1",
    ]) expect(adapterFor(other)).toBeUndefined();
  });

  it("reads the nested thread as flat comments with parents", async () => {
    const p = page(URL_, item(1, [item(2, [item(3)]), item(4)], { title: "Title", type: "story" }));
    const thread = await read(p);
    expect(p.asked).toEqual(["https://hn.algolia.com/api/v1/items/1"]);
    expect(thread.title).toBe("Title");
    expect(thread.truncated).toBe(false);
    expect(thread.comments.map((c) => [c.id, c.parentId])).toEqual([
      ["2", null], ["4", null], ["3", "2"],
    ]);
  });

  it("turns comment HTML into plain text", async () => {
    const html = `It&#x27;s &quot;fine&quot; &gt; &lt;b&gt;<p>See <a href="x">https:&#x2F;&#x2F;a.b</a> &amp;amp;`;
    const thread = await read(page(URL_, item(1, [item(2, [], { text: html })], { title: "t" })));
    expect(thread.comments[0]!.text).toBe(`It's "fine" > <b>\n\nSee https://a.b &amp;`);
  });

  it("skips deleted comments but keeps their replies", async () => {
    const tree = item(1, [item(2, [item(3, [item(4)])], { text: null, author: null })], { title: "t" });
    const thread = await read(page(URL_, tree));
    expect(thread.comments.map((c) => [c.id, c.parentId])).toEqual([["3", null], ["4", "3"]]);
  });

  it("caps at 150 comments, keeping parents, and says so", async () => {
    const tops = Array.from({ length: 100 }, (_, i) => item(1000 + i, [item(2000 + i)]));
    const thread = await read(page(URL_, item(1, tops, { title: "t" })));
    expect(thread.comments).toHaveLength(150);
    expect(thread.truncated).toBe(true);
    const ids = new Set(thread.comments.map((c) => c.id));
    expect(thread.comments.every((c) => c.parentId === null || ids.has(c.parentId))).toBe(true);
  });

  it("reports a failed fetch", async () => {
    await expect(read(page(URL_, {}, 404))).rejects.toThrow(/404/);
  });
});
