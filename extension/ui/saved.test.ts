import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Graph, Thread } from "../types";
import { NO_EDITS } from "./edits";
import { recent, save } from "./saved";

const held = vi.hoisted(() => ({ data: {} as Record<string, unknown> }));
vi.mock("wxt/browser", () => ({
  browser: { storage: { local: {
    get: async (key: string | null) => (key === null ? { ...held.data } : { [key]: held.data[key] }),
    set: async (values: object) => void Object.assign(held.data, values),
    remove: async (keys: string[]) => keys.forEach((k) => delete held.data[k]),
  } } },
}));

const graph: Graph = { claimId: "claim", nodes: [], edges: [], dropped: [] };
const thread = (n: number): Thread => ({ source: "s", url: `https://x.test/item?id=${n}`, title: `t${n}`, comments: [], truncated: false });

describe("recent analyses", () => {
  beforeEach(() => {
    held.data = { unrelated: 1 };
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => ++now);
  });
  it("lists what was saved, newest first", async () => {
    await save({ thread: thread(1), graph, edits: NO_EDITS });
    await save({ thread: thread(2), graph, edits: NO_EDITS });
    expect(await recent()).toEqual([
      { url: "https://x.test/item?id=2", title: "t2", at: 2 },
      { url: "https://x.test/item?id=1", title: "t1", at: 1 },
    ]);
  });
});
