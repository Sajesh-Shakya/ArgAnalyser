import { describe, expect, it } from "vitest";
import { analyzeThread, proposeClaim } from "./api";
import type { Thread } from "../types";

const thread: Thread = { source: "test", title: "t", comments: [], truncated: false };
const answering = (status: number, body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

describe("server client", () => {
  it("returns the proposed claim", async () => {
    expect(await proposeClaim(thread, null, answering(200, { claim: "C." }))).toBe("C.");
  });

  it("says how to start the server when it is down", async () => {
    const down = (async () => { throw new TypeError("Failed to fetch"); }) as typeof fetch;
    await expect(proposeClaim(thread, null, down)).rejects.toThrow(/isn't running.*uv run python app\.py/s);
  });

  it("passes the server's explanation on", async () => {
    await expect(analyzeThread(thread, "C.", null, answering(502, { detail: "No key." })))
      .rejects.toThrow("No key.");
  });
});
