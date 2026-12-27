# Discussion-thread argument analyzer: build plan for Claude Code

Written 27 December 2026. Put this file in an empty repository as `PLAN.md`, next to the original goals document as `GOALS.md`. Build one milestone per session, in order. Updated the same day with Sajesh's answers: this is a personal project, Hacker News comes first, and the aim is to cover the popular discussion sites, especially those with more disagreement and misinformation. Lines marked **Assumed** are choices Sajesh has not confirmed.

## 1. What we are building

A Chrome extension with a side panel. On a discussion page, the user clicks "Analyze", confirms the claim being debated, and sees:

- the thread's verdict on that claim, with its strength from 0 to 1
- a graph of which comments support or attack what
- comments ranked by the strength they keep after rebuttal
- controls to switch off a comment, change a weight or add a counter-argument, with the verdict updating at once

The verdict describes **how the debate in this thread stands, not whether the claim is true**. Label it "Supported in this thread", "Rejected in this thread" or "Contested", and keep valid / invalid / contested as internal names. This matters most on the sites we are heading for: if most replies repeat a false claim, the thread supports it, and the app must not present that as a fact-check. Milestone 10 adds outside evidence.

Out of scope for the toy version: accounts, hosting, Chrome Web Store release, and training. More sites are in scope, but only one at a time and only after the Hacker News version works.

## 2. Extension or api-anything?

They do different jobs. The extension is the product: it sees the open page and shows the result. [api-anything](https://github.com/goodnight000/api-anything) only fetches website data. It could supply comments, but something else would still have to be the interface. (Assumed: the repository meant is `goodnight000/api-anything`, the most-starred match by a wide margin.)

| | Extension | api-anything |
|---|---|---|
| Role | Interface and capture | Capture only |
| User installs | The extension | Node 22.13+ and a local process |
| Hacker News | Read the item ID, then call a public API | Has a `getComments` read |
| Reddit | Reads what the user's page has loaded | `listComments` returns about 25 top threads and replies; its docs say Reddit often answers `blocked` |
| Breaks when | The page's HTML changes | The site's requests change, or it blocks the client |
| Terms | Check each site's terms before release | Same; its README leaves this to the user |

**Decision:** build the extension. Keep api-anything as an optional development tool for collecting test threads. Nothing in the app should depend on it.

**Site order.** Hacker News is confirmed as first. The rest is Assumed:

| Order | Site | How comments are read | Catch |
|---|---|---|---|
| 1 | Hacker News | Public API | Fewer heated claims; many root posts are links |
| 2 | Reddit | The page the user has open | Collapsed replies are missing until expanded; breaks when the HTML changes |
| 3 | Bluesky | [Public thread API](https://docs.bsky.app/docs/api/app-bsky-feed-get-post-thread) | Smaller site, but an easy source of short, political posts |
| 4 | X | Official API, [$0.005 per post read](https://docs.x.com/x-api/getting-started/pricing) | About $0.50 for a 100-reply thread |

Reddit's own API is not an option for a new project: it reportedly stopped taking new access requests on 31 October 2026 and closes to everyone in March 2027 ([PPC Land](https://ppc.land/reddit-to-halt-public-data-api-access-in-march-2027-as-14-000-apps-register/)). Read the site's current terms before building each adapter.

**Adapter rule.** An adapter has two functions, `matches(url)` and `getThread(page) -> Thread`. Everything after that is site-independent: no site names in the solver, extraction or UI. Adding a site should mean adding one adapter and its saved test pages, and nothing else. Set `truncated` whenever comments could be missing.

## 3. Architecture

```
extension/   TypeScript, Manifest V3, side panel
  adapters/  one per site: page -> Thread
  solver/    pure TypeScript: Graph -> strengths, verdict, attributions
  ui/        graph, ranking, controls
server/      Python, FastAPI, localhost only
  extract/   Thread -> Graph, using an LLM
  scoring/   base scores: neutral, prompted, later BSM
eval/        saved threads, hand labels, scripts
```

- **The solver runs in the browser** so sliders respond without a network call. It is the only solver; Python uses Uncertainpy solely to produce test values.
- **The LLM key stays in the server's environment**, never in the extension. The server binds to 127.0.0.1 and accepts only the extension's origin.
- Python is used for the server because ITA's Base Score Model (Phase 2) is Python.

Suggested libraries: WXT and React for the extension, Cytoscape.js for the graph, Pydantic for schemas. Swap any that cause trouble.

### Data shapes

```ts
type Comment = { id: string; parentId: string | null; author: string; text: string; createdAt?: string };
type Thread  = { source: string; url?: string; title: string; comments: Comment[]; truncated: boolean };

type Node  = { id: string; kind: "claim" | "comment" | "user"; text: string; tau: number; enabled: boolean };
type Edge  = { from: string; to: string; polarity: "support" | "attack"; w: number; rationale: string };
type Graph = { claimId: string; nodes: Node[]; edges: Edge[]; dropped: { id: string; reason: string }[] };
```

Always look comments up by `id`, never by list position.

## 4. Reasoning design

These points refine or depart from the goals document. Each has a reason; do not undo one silently.

### 4.1 Settle the claim first
Many root posts are links or questions, not claims. Have the LLM propose one declarative claim, then let the user edit it before extraction. Let the user start from any comment too, to analyze a sub-debate.

### 4.2 One outgoing edge per comment
ArgRAG adds evidence-to-evidence relations in **both** directions, so any such pair creates a cycle. Threads already have a direction: a reply answers its parent. So:

1. Classify each comment against its **parent**: support, attack or none. Give the LLM the claim and the ancestor chain as context.
2. If the relation is "none", classify it against the **claim**. If it is relevant there, point its edge at the claim.
3. If neither applies, drop it and record why. If it has relevant descendants, run step 2 on them.

This gives a tree, which matters for three reasons: one forward pass solves it, the EW-QBAF paper's contestability results assume acyclic graphs, and a rebuttal is not counted twice (once against its parent and again against the claim).

Do **not** filter by relevance to the claim first, as ArgRAG does. "That study was retracted" looks irrelevant to the claim but is a decisive attack on its parent.

Later option: cross-branch edges, always from the newer comment to the older one, which stays acyclic. Keep ArgRAG's two-way graph as an evaluation baseline only.

### 4.3 Semantics: Quadratic Energy (QE) by default, DF-QuAD as a switch
Both use `strength = tau - tau*h(-a) + (1-tau)*h(a)`, where each child contributes `x = strength(child) * w`:

- **QE:** `a = sum(support x) - sum(attack x)`, `h(a) = max(0,a)^2 / (1 + max(0,a)^2)`
- **DF-QuAD:** `a = F(support x) - F(attack x)`, `F(x...) = 1 - prod(1-x)`, `F() = 0`, `h(a) = max(0,a)`

Claim strength when every comment has tau 0.5, every weight is 1, and all replies address the claim directly (computed, and checked against Uncertainpy for the starred rows):

| Supporters / attackers | DF-QuAD | QE |
|---|---|---|
| 1 / 0 * | 0.750 | 0.600 |
| 2 / 0 | 0.875 | 0.750 |
| 2 / 1 * | 0.625 | 0.600 |
| 5 / 2 * | 0.609 | 0.846 |
| 20 / 10 * | 0.500 | 0.981 |

With verdict cut-offs at 1/3 and 2/3, this shows two problems:

- **DF-QuAD calls a claim valid after one neutral supporting reply**, and saturates in long threads, so 20 against 10 looks like a tie. That is why QE is the default.
- **QE rewards headcount.** Ten people repeating one point count ten times. Merge near-duplicate arguments under the same target into one node, keeping the member comments listed.

Also show "Not enough debate" instead of a verdict when fewer than three comments survive filtering (Assumed; tune it in milestone 5). If the two semantics disagree on the verdict, say so in the panel.

### 4.4 Scores and weights
- `tau(claim) = 0.5` always. Comments start at 0.5, as in ArgRAG.
- `tau` is how sound the comment is by itself. `w` is how directly it bears on its target. What reaches the target is the comment's **final strength** times `w`, not `tau` times `w`; they are equal only when nothing replies to the comment. Ask for them in separate prompts, so one does not leak into the other.
- **Phase 2 caveat:** ITA's Base Score Model takes claim, argument *and* support/attack as input. Its score is therefore relative to the claim, not intrinsic quality, and overlaps with `w`. For a nested reply, pass the parent's text as the claim. Compare "BSM with w = 1" against "BSM with w" before using both.

### 4.5 Explaining the result
- **G-RAE:** raise or lower one edge weight by 1e-5, re-solve, and divide the change in claim strength by the perturbation. Keep the weight within [0, 1].
- **Removal impact:** set the edge to 0 and report the change in claim strength.

Show removal impact as the main number. QE's slope is zero when support and attack balance exactly, so every direct edge's G-RAE is then zero, although removing one could move the verdict.

## 5. Known traps

- **Do not copy the demo notebook's Uncertainpy code.** It assigns to `bag.arguments[id]` directly. With the current Uncertainpy (commit `cdf67c2`) this skips registration, and every strength silently stays at 0.5, which the notebook reads as "true". Use `bag.add_argument(...)`. Edge weights go in as the third argument of `add_support` and `add_attack`.
- The notebook also looks up evidence text by loop position, so passages are mislabelled, and it has no path for "everything was irrelevant" or for a failed LLM reply.
- Uncertainpy has no licence file. Use it to generate test values; do not copy its code into the repository.
- Comments are untrusted input. Delimit them in prompts, accept only known comment IDs back, and render them as text, never HTML.
- ITA's checkpoints need a CUDA GPU. The Qwen3-8B backbone alone is about 16 GB; there are also Gemma 4 E4B versions.

## 6. Milestones

Do not start a milestone until the previous one's checks pass.

### Phase 1: working prototype

**M1. Solver.** Pure TypeScript: both semantics, verdict, G-RAE, removal impact, cycle detection that raises an error.
*Done when:*
- it matches every row in section 4.3 to 3 decimals
- a supporter attacked by one reply gives a claim strength of 0.625 (DF-QuAD) and 0.569 (QE)
- one supporter with `w = 0.3` gives 0.575 under DF-QuAD
- it matches Uncertainpy on 50 random weighted trees to within 0.005
- an edge with `w = 0` gives the same result as no edge

**M2. Extraction.** The server's `POST /analyze`: Thread in, Graph out, starting from pasted JSON. Use structured outputs, and put the provider behind a small interface. Batch comments, keeping each one's ancestor chain. Cache by content hash.
*Done when:* three saved threads produce valid graphs; a thread that is all off-topic returns "Not enough debate"; a malformed LLM reply is retried once and then reported, not swallowed; tests run on recorded replies without a key.

**M3. Extension on Hacker News.** Side panel, item-ID detection, fetch, claim confirmation, verdict, ranked list. First confirm that the Algolia endpoint (`https://hn.algolia.com/api/v1/items/{id}`) returns the nested thread; otherwise use the [official API](https://github.com/HackerNews/API). Cap at 150 comments and tell the user when the thread was cut.
*Done when:* it works on three live threads of different sizes, and server-down and no-comments states have clear messages.

**M4. Graph and contesting.** Interactive graph, comment on/off, add a counter-argument, reset, and "what changed" (old and new verdict). Weight sliders can ship here, since the solver already supports them.
*Done when:* an edit on a 100-node graph updates in under 100 ms, and reset restores the original result exactly.

**M5. Check it against people.** Hand-label about 5 Hacker News threads: each comment's target and relation, plus an overall verdict. Label before looking at the output.
*Report:* relation accuracy, and verdict agreement against one baseline: asking the LLM directly for a verdict. Add the star-graph and ArgRAG two-way baselines only if you want to know which design choice helps. Five threads can reveal faults but cannot support accuracy claims.

**Stop here and review.** If relation accuracy is poor, better scores will not rescue the verdict.

**M6. Second site: Reddit.** One new adapter that reads the open page, plus saved HTML pages as tests. Then label 5 contentious Reddit threads the same way as in M5, because sarcasm, jokes and pile-ons are where extraction is likeliest to fail.
*Done when:* the adapter passes on the saved pages; collapsed replies set `truncated`; no file outside `adapters/` and the extension manifest changed. If something else had to change, fix the boundary before adding a third site.

### Phase 2: learned scores
**M7.** Add prompted `tau`, then ITA's `bsm-g-sem` as a separate GPU job. Its input is a CSV with `claim,is_support,argument`. Compare neutral, prompted and BSM scores on the M5 and M6 threads. ITA trained on LLM-written arguments, so its transfer to informal comments is something to test, not assume.

### Phase 3: weights and learning
**M8.** Add LLM-estimated `w`, G-RAE highlighting, and "what would it take to flip this?" using the EW-QBAF paper's contestability algorithm.
**M9, optional.** Learn weights by backpropagation. This needs far more labelled threads than M5 and M6 provide.
**M10, optional.** Outside evidence. Retrieve passages about the claim, as ArgRAG does, and add them as a separate, visibly different node type. Show two verdicts side by side: the thread alone, and the thread plus evidence. The gap between them is the misinformation signal.

## 7. LLM choice

**Assumed:** Claude, using `claude-opus-5-6` ($4 / $20 per million input / output tokens). At a rough 12,000 input and 6,000 output tokens for a 100-comment thread, that is about $0.17 before thinking tokens. In M5, also run `claude-haiku-5-5` ($0.10 / $0.50) and switch if its relation accuracy holds up. Opus 5.6 requires 30-day data retention.

## 8. First prompt for Claude Code

> Read PLAN.md and GOALS.md. PLAN.md wins where they differ. Create a CLAUDE.md with the run and test commands, the data shapes from section 3 and the traps from section 5. Then build milestone M1 only, writing the tests from its "Done when" list first. Show me the test output, list anything in the plan you think is wrong, and stop before M2.

For later sessions: "Read PLAN.md and CLAUDE.md, then build M2 only. Stop when its checks pass."

## 9. Not verified

- No LLM extraction or extension code has been run; only the solver arithmetic was checked.
- The Hacker News endpoints were not called from the planning environment.
- The Reddit dates come from press coverage, not from Reddit's own post. Neither Reddit's nor X's current terms on extensions reading an open page were checked.
- X's price comes from its documentation; whether fetching all replies to a post adds other charges was not checked. The Bluesky API was not called.
- Deep Gamblers is cited in the goals but its paper is not in the project files, so nothing here relies on it. The fixed 1/3 and 2/3 cut-offs come from ITA and are not a learned abstention rule.
