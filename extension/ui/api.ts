import type { Graph, Thread } from "../types";

const SERVER = "http://127.0.0.1:8765";

async function post<T>(path: string, body: unknown, send: typeof fetch): Promise<T> {
  let reply: Response;
  try {
    reply = await send(SERVER + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(
      "The analysis server isn't running. In the project's server folder, run: uv run python app.py",
    );
  }
  const data = await reply.json().catch(() => null);
  if (!reply.ok) {
    const detail = typeof data?.detail === "string" ? data.detail : `HTTP ${reply.status}`;
    throw new Error(detail);
  }
  return data as T;
}

export const proposeClaim = async (thread: Thread, rootId: string | null, send: typeof fetch = fetch) =>
  (await post<{ claim: string }>("/claim", { thread, rootId }, send)).claim;

export const analyzeThread = (
  thread: Thread,
  claim: string,
  rootId: string | null,
  send: typeof fetch = fetch,
) => post<Graph>("/analyze", { thread, claim, rootId }, send);
