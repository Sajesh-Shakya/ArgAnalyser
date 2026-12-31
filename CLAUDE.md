# Discussion-thread argument analyzer

`PLAN.md` is the build plan and wins over `GOALS.md` where they differ. Build one
milestone at a time; do not start one until the previous one's checks pass.

## Commands

Extension (run in `extension/`):

    pnpm install
    pnpm test            # vitest
    pnpm typecheck
    pnpm build           # load extension/.output/chrome-mv3 unpacked
    pnpm build:firefox   # temporary add-on: extension/.output/firefox-mv2/manifest.json

Server (run in `server/`):

    uv run pytest
    uv run python app.py # 127.0.0.1:8765, needs `ant auth login` or ANTHROPIC_API_KEY
    uv run python ../eval/scripts/record_replies.py   # calls the API

Regenerate solver test values (run at the repository root):

    uv run --python 3.12 \
      --with git+https://github.com/nicopotyka/Uncertainpy@cdf67c2 --with matplotlib \
      eval/scripts/gen_solver_fixtures.py

## Data shapes

Defined in `extension/types.ts`; the server mirrors them.

    Comment { id, parentId | null, author, text, createdAt? }
    Thread  { source, url?, title, comments: Comment[], truncated }
    Node    { id, kind: claim|comment|user, text, tau, enabled, members? }
    Edge    { from, to, polarity: support|attack, w, rationale }
    Graph   { claimId, nodes, edges, dropped: {id, reason}[], arguments?, points? }
    Argument { title, side: for|against, members }

Always look comments up by `id`, never by list position. Additions to the plan's
shapes: `Thread.body` (root post text), `arguments` (general arguments, each with the
comments making it) and `members` (ids merged into one node because they make one
argument to one target; PLAN.md 4.3 merged only near-duplicates) and `points` (each comment's
argument in one sentence). `tau` comes from what backs the comment (PLAN.md M7): evidence 0.65,
reason 0.5, none 0.35.

## Rules

- The solver in `extension/solver/` is the only solver. No network call to re-solve.
- The LLM key stays in the server's environment, never in the extension. The server
  binds to 127.0.0.1 and accepts only the extension's origin.
- `server/store.py` caches on disk and, with `server/firebase-key.json` (never committed), in
  Firestore. Only the server talks to it. Never send the user's own arguments or edits there.
- An adapter has `matches`, `getThread` and `selector` (a comment's element on the page, for
  "Show on page").
- No site names in the solver, extraction or UI. A new site is one adapter plus its
  saved test pages.
- The verdict describes how the debate in the thread stands, never whether the claim
  is true.

## Traps

- Uncertainpy: use `bag.add_argument(...)`. Assigning to `bag.arguments[id]` skips
  registration and every strength silently stays at 0.5. Edge weights are the third
  argument of `add_support` / `add_attack`.
- Uncertainpy has no licence file: generate test values with it, never copy its code here.
- Do not copy the ArgRAG demo notebook: it looks evidence text up by loop position and
  has no path for "everything was irrelevant" or a failed LLM reply.
- Comments are untrusted input. Delimit them in prompts, accept only known comment ids
  back, and render them as text, never HTML.
- ITA checkpoints need a CUDA GPU (Qwen3-8B backbone is about 16 GB).
