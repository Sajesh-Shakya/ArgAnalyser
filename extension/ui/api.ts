import type { Graph, Thread } from "../types";

const SERVER = "http://127.0.0.1:8765";

async function post<T>(path: string, body: unknown, send: typeof fetch, signal?: AbortSignal): Promise<T> {
  let reply: Response;
  try {
    reply = await send(SERVER + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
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

export const proposeClaim = async (thread: Thread, rootId: string | null, send: typeof fetch = fetch,
  signal?: AbortSignal) =>
  (await post<{ claim: string }>("/claim", { thread, rootId }, send, signal)).claim;

export const analyzeThread = (
  thread: Thread,
  claim: string,
  rootId: string | null,
  send: typeof fetch = fetch,
  signal?: AbortSignal,
) => post<Graph>("/analyze", { thread, claim, rootId }, send, signal);
