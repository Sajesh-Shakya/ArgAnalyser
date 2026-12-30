"""Thread -> Graph (PLAN.md 4.2 and 4.3). Knows nothing about particular sites."""

import hashlib
import json
import logging
from concurrent.futures import ThreadPoolExecutor
from typing import Literal, NamedTuple

from pydantic import BaseModel

from . import prompts
from .llm import LLMReplyError, Provider
from .schemas import Argument, Comment, Dropped, Edge, Graph, Node, Thread

# Small batches run side by side: the wait is the longest reply, not the sum.
BATCH = 5
WORKERS = 24
# Characters kept of each comment above the parent. The parent is given in full.
CONTEXT = 300
# Characters of each comment shown when grouping; its rationale carries the gist.
EXCERPT = 200
MOST_ARGUMENTS = 8
MATCH_BATCH = 12  # comments matched to arguments in one call
log = logging.getLogger(__name__)

CLAIM_ID = "claim"


class ExtractionError(Exception):
    pass


Relation = Literal["support", "attack", "none"]


class Result(BaseModel):
    id: str
    rationale: str  # before the relations, so the model reasons first
    to_parent: Relation
    to_claim: Relation


class Classifications(BaseModel):
    results: list[Result]


class Placed(NamedTuple):
    target: str
    polarity: str
    rationale: str


class Titles(BaseModel):
    arguments: list[str]


class Made(BaseModel):
    id: str
    argument: int  # 1-based position in the titles; 0 for none


class Assignments(BaseModel):
    results: list[Made]


class Claim(BaseModel):
    claim: str


def _ask(provider: Provider, system: str, payload: dict, schema, problem=lambda reply: None):
    """One call, retried once if the reply is unusable."""
    prompt = prompts.data_block(payload)
    errors = []
    for _ in range(2):
        try:
            reply = provider.complete(system, prompt, schema)
        except LLMReplyError as error:
            errors.append(str(error))
            continue
        if not (error := problem(reply)):
            return reply
        errors.append(error)
    raise ExtractionError(f"The model gave an unusable reply twice: {errors[-1]}")


def _subtree(thread: Thread, root_id: str | None) -> list[Comment]:
    """The comments under analysis, with parents outside that set removed."""
    by_id = {c.id: c for c in thread.comments}
    if len(by_id) != len(thread.comments) or CLAIM_ID in by_id:
        raise ExtractionError("Thread has duplicate or reserved comment ids.")
    if root_id is not None and root_id not in by_id:
        raise ExtractionError(f"Unknown starting comment: {root_id}")

    def chain_reaches_root(comment):
        seen = set()
        while comment.parentId in by_id:
            if comment.id in seen:
                raise ExtractionError("Thread has a reply loop.")
            seen.add(comment.id)
            if comment.parentId == root_id:
                return True
            comment = by_id[comment.parentId]
        return root_id is None

    chosen = [c for c in thread.comments if chain_reaches_root(c)]
    ids = {c.id for c in chosen}
    return [c if c.parentId in ids else c.model_copy(update={"parentId": None}) for c in chosen]


def _ancestors(by_id: dict[str, Comment], comment: Comment) -> list[str]:
    chain = []
    while comment.parentId is not None:
        chain.append(comment.parentId)
        comment = by_id[comment.parentId]
    return chain[::-1]


def _classify(provider, claim, by_id, ids: list[str], memo=None) -> dict[str, Result]:
    """Every comment against its parent and against the claim, in one round of calls. With a
    memo, only comments not judged before are sent: a thread that has grown costs its new ones."""
    def shown(i: str) -> dict:
        comment, chain = by_id[i], _ancestors(by_id, by_id[i])
        return {"id": i,
                "earlier": [by_id[a].text[:CONTEXT] for a in chain[:-1]],
                "parent": by_id[comment.parentId].text if comment.parentId else None,
                "comment": comment.text}

    def one(batch: list[str]):
        items = [shown(i) for i in batch]

        def problem(reply):
            got = sorted(r.id for r in reply.results)
            if got != sorted(batch):
                return f"expected one result for each of {len(batch)} ids, got {len(got)}"

        payload = {"claim": claim, "comments": items}
        return _ask(provider, prompts.RELATIONS, payload, Classifications, problem).results

    keys, known = {}, {}
    if memo is not None:
        # Everything the judgement depends on, and not the number: that shifts as a thread grows.
        judge = [provider.name, getattr(provider, "effort", None), prompts.VERSION, claim]
        keys = {i: _digest(judge, {k: v for k, v in shown(i).items() if k != "id"}) for i in ids}
        stored = memo.get_many(list(keys.values()))
        known = {i: Result(id=i, **stored[k]) for i, k in keys.items() if k in stored}
    new = [i for i in ids if i not in known]
    batches = [new[i : i + BATCH] for i in range(0, len(new), BATCH)]
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        for results in pool.map(one, batches):
            known.update({r.id: r for r in results})
            if memo is not None:  # kept batch by batch, so a later failure loses nothing
                memo.put_many({keys[r.id]: r.model_dump(exclude={"id"}) for r in results})
    return known


def _digest(*parts) -> str:
    return hashlib.sha256(json.dumps(parts, sort_keys=True).encode()).hexdigest()




def _place(provider, claim, comments: list[Comment], memo=None) -> dict[str, Placed]:
    """Give each relevant comment exactly one target (PLAN.md 4.2): its parent if that is
    in the graph and they are related, otherwise the claim, otherwise none."""
    by_id = {c.id: c for c in comments}
    # In thread order, so a batch tends to share its ancestors.
    results = _classify(provider, claim, by_id, list(by_id), memo)
    placed: dict[str, Placed] = {}
    for i in sorted(by_id, key=lambda i: len(_ancestors(by_id, by_id[i]))):  # parents first
        parent, result = by_id[i].parentId, results[i]
        if parent in placed and result.to_parent != "none":
            placed[i] = Placed(parent, result.to_parent, result.rationale)
        elif result.to_claim != "none":
            placed[i] = Placed(CLAIM_ID, result.to_claim, result.rationale)
    return placed


def _sides(placed: dict[str, Placed]) -> dict[str, str]:
    """Whether each comment ends up helping the claim: disputing a critic helps it."""
    def side(i):
        target, polarity, _ = placed[i]
        helps = target == CLAIM_ID or side(target) == "for"
        return "for" if helps == (polarity == "support") else "against"
    return {i: side(i) for i in placed}


def _arguments(provider, claim, comments, placed: dict[str, Placed]) -> list[Argument]:
    """The general arguments being made, each with its comments. For each side, one call names
    them and small parallel batches match comments to them: asked for both at once, asi1
    often stopped partway through the list."""
    sides = _sides(placed)

    def one(side: str) -> list[Argument]:
        mine = [c for c in comments if sides.get(c.id) == side]
        if len(mine) < 2:
            return []
        reply = _ask(provider, prompts.ARGUMENTS, {
            "claim": claim, "side": "helps the claim" if side == "for" else "hurts the claim",
            "comments": [{"point": placed[c.id].rationale, "text": c.text[:EXCERPT]} for c in mine],
        }, Titles, lambda r: None if any(t.strip() for t in r.arguments) else "no arguments named")
        titles = [t.strip()[:200] for t in reply.arguments if t.strip()][:MOST_ARGUMENTS]

        def match(batch: list[Comment]) -> list[Made]:
            wanted = sorted(c.id for c in batch)

            def problem(reply):
                got = sorted(m.id for m in reply.results)
                return None if got == wanted else f"expected one result for each of {len(wanted)} ids, got {len(got)}"

            return _ask(provider, prompts.MAKES, {
                "arguments": [{"number": n, "argument": t} for n, t in enumerate(titles, 1)],
                "comments": [{"id": c.id, "point": placed[c.id].rationale} for c in batch],
            }, Assignments, problem).results

        batches = [mine[i:i + MATCH_BATCH] for i in range(0, len(mine), MATCH_BATCH)]
        with ThreadPoolExecutor(max_workers=WORKERS) as pool:
            made = {m.id: m.argument for results in pool.map(match, batches) for m in results}
        found = [Argument(title=t, side=side, members=[c.id for c in mine if made[c.id] == n])
                 for n, t in enumerate(titles, 1)]
        return [a for a in found if a.members]

    def grouped(side: str) -> list[Argument]:
        try:
            return one(side)
        except ExtractionError as error:  # the analysis stands without it: comments stay separate
            log.warning("could not group the comments %s the claim: %s", side, error)
            return []

    with ThreadPoolExecutor(max_workers=2) as pool:
        return [argument for found in pool.map(grouped, ("for", "against")) for argument in found]


def _merge(placed: dict[str, Placed], arguments: list[Argument]) -> dict[str, list[str]]:
    """Comments making one argument to one target count once: {kept id: all member ids}.
    Replies to any of them then answer the merged node, so rebuttals that agree merge in turn.
    Everything merged shares a target, so the graph stays a tree."""
    argument = {i: n for n, a in enumerate(arguments) for i in a.members}

    def depth(i):
        return 0 if placed[i].target == CLAIM_ID else 1 + depth(placed[i].target)

    merged, kept_as, first = {}, {}, {}
    for i in sorted(placed, key=depth):  # targets before the replies to them
        if i not in argument:
            continue
        target, polarity, _ = placed[i]
        kept = first.setdefault((argument[i], kept_as.get(target, target), polarity), i)
        kept_as[i] = kept
        if kept != i:
            merged.setdefault(kept, [kept]).append(i)
    return merged


def extract(thread: Thread, claim: str, provider: Provider, root_id: str | None = None,
            memo=None) -> Graph:
    # The model sees the comments numbered from 1: long site ids are easily miscopied.
    real = {str(n): c.id for n, c in enumerate(thread.comments, 1)}
    number = {c.id: str(n) for n, c in enumerate(thread.comments, 1)}
    comments = [c.model_copy(update={"id": number[c.id], "parentId": number.get(c.parentId)})
                for c in _subtree(thread, root_id)]
    placed = _place(provider, claim, comments, memo)
    arguments = _arguments(provider, claim, comments, placed)
    merged = _merge(placed, arguments)
    absorbed = {m: kept for kept, members in merged.items() for m in members if m != kept}

    nodes = [Node(id=CLAIM_ID, kind="claim", text=claim, tau=0.5)]
    edges, dropped = [], []
    for c in comments:
        if c.id not in placed:
            dropped.append(Dropped(id=real[c.id], reason="neither supports nor attacks its parent or the claim"))
        elif c.id not in absorbed:
            target, polarity, rationale = placed[c.id]
            target = absorbed.get(target, target)
            members = [real[m] for m in merged[c.id]] if c.id in merged else None
            nodes.append(Node(id=real[c.id], kind="comment", text=c.text, tau=0.5, members=members))
            edges.append(Edge(from_=real[c.id], to=real.get(target, target),
                              polarity=polarity, w=1.0, rationale=rationale))
    for argument in arguments:
        argument.members = [real[m] for m in argument.members]
    return Graph(claimId=CLAIM_ID, nodes=nodes, edges=edges, dropped=dropped,
                 arguments=arguments or None)


def propose_claim(thread: Thread, provider: Provider, root_id: str | None = None) -> str:
    comments = _subtree(thread, root_id)
    root = next((c.text for c in thread.comments if c.id == root_id), None)
    payload = {
        "title": thread.title,
        "post": root if root_id else thread.body,
        "replies": [c.text[:600] for c in comments if c.parentId is None][:12],
    }
    return _ask(provider, prompts.CLAIM, payload, Claim,
                lambda r: None if r.claim.strip() else "the claim was empty").claim.strip()
