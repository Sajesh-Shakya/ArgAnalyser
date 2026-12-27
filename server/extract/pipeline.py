"""Thread -> Graph (PLAN.md 4.2 and 4.3). Knows nothing about particular sites."""

from concurrent.futures import ThreadPoolExecutor
from typing import Literal

from pydantic import BaseModel

from . import prompts
from .llm import LLMReplyError, Provider
from .schemas import Comment, Dropped, Edge, Graph, Node, Thread

BATCH = 25
CLAIM_ID = "claim"


class ExtractionError(Exception):
    pass


class Result(BaseModel):
    id: str
    relation: Literal["support", "attack", "none"]
    rationale: str


class Classifications(BaseModel):
    results: list[Result]


class DuplicateGroups(BaseModel):
    groups: list[list[str]]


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


def _classify(provider, claim, by_id, ids: list[str], against_claim: bool) -> dict[str, Result]:
    def one(batch: list[str]):
        texts, items = {}, []
        for i in batch:
            comment = by_id[i]
            chain = _ancestors(by_id, comment)
            texts.update({a: by_id[a].text for a in chain})
            target = "claim" if against_claim or comment.parentId is None else "parent"
            items.append({"id": i, "parent": comment.parentId, "ancestors": chain,
                          "target": target, "text": comment.text})

        def problem(reply):
            got = sorted(r.id for r in reply.results)
            if got != sorted(batch):
                return f"expected one result for each of {len(batch)} ids, got {len(got)}"

        payload = {"claim": claim, "texts": texts, "comments": items}
        return _ask(provider, prompts.RELATIONS, payload, Classifications, problem).results

    batches = [ids[i : i + BATCH] for i in range(0, len(ids), BATCH)]
    with ThreadPoolExecutor(max_workers=4) as pool:
        return {r.id: r for results in pool.map(one, batches) for r in results}


def _place(provider, claim, comments: list[Comment]) -> dict[str, tuple[str, Result]]:
    """Give each relevant comment exactly one target: {id: (target id, result)}."""
    by_id = {c.id: c for c in comments}
    order = sorted(by_id, key=lambda i: len(_ancestors(by_id, by_id[i])))  # parents first
    vs_parent = _classify(provider, claim, by_id, order, against_claim=False)
    vs_claim = _classify(
        provider, claim, by_id,
        [i for i in order if by_id[i].parentId and vs_parent[i].relation == "none"],
        against_claim=True,
    )

    while True:
        placed, decided, pending = {}, set(), []
        for i in order:
            parent = by_id[i].parentId
            if parent is not None and parent not in decided:
                continue
            first = vs_parent[i]
            if parent is None or (parent in placed and first.relation != "none"):
                if first.relation != "none":
                    placed[i] = (parent or CLAIM_ID, first)
            elif i not in vs_claim:  # the parent was dropped: ask about the claim instead
                pending.append(i)
                continue
            elif vs_claim[i].relation != "none":
                placed[i] = (CLAIM_ID, vs_claim[i])
            decided.add(i)
        if not pending:
            return placed
        vs_claim.update(_classify(provider, claim, by_id, pending, against_claim=True))


def _duplicates(provider, claim, comments, placed) -> dict[str, list[str]]:
    """Near-duplicates under one target with one polarity: {kept id: all member ids}."""
    siblings: dict[tuple[str, str], list[str]] = {}
    for c in comments:
        if c.id in placed:
            target, result = placed[c.id]
            siblings.setdefault((target, result.relation), []).append(c.id)
    offered = [ids for ids in siblings.values() if len(ids) > 1]
    if not offered:
        return {}

    def problem(reply):
        used = [i for group in reply.groups for i in group]
        if len(used) != len(set(used)):
            return "an id appears in more than one duplicate set"
        if any(not any(set(g) <= set(o) for o in offered) for g in reply.groups):
            return "a duplicate set has unknown ids or crosses groups"

    text = {c.id: c.text for c in comments}
    payload = {"claim": claim, "groups": [[{"id": i, "text": text[i]} for i in g] for g in offered]}
    reply = _ask(provider, prompts.DUPLICATES, payload, DuplicateGroups, problem)
    position = {c.id: n for n, c in enumerate(comments)}
    return {m[0]: m for g in reply.groups if len(g) > 1 for m in [sorted(g, key=position.get)]}


def extract(thread: Thread, claim: str, provider: Provider, root_id: str | None = None) -> Graph:
    comments = _subtree(thread, root_id)
    placed = _place(provider, claim, comments)
    merged = _duplicates(provider, claim, comments, placed)
    absorbed = {m: kept for kept, members in merged.items() for m in members if m != kept}

    nodes = [Node(id=CLAIM_ID, kind="claim", text=claim, tau=0.5)]
    edges, dropped = [], []
    for c in comments:
        if c.id not in placed:
            dropped.append(Dropped(id=c.id, reason="neither supports nor attacks its parent or the claim"))
        elif c.id not in absorbed:
            target, result = placed[c.id]
            nodes.append(Node(id=c.id, kind="comment", text=c.text, tau=0.5, members=merged.get(c.id)))
            edges.append(Edge(from_=c.id, to=absorbed.get(target, target),
                              polarity=result.relation, w=1.0, rationale=result.rationale))
    return Graph(claimId=CLAIM_ID, nodes=nodes, edges=edges, dropped=dropped)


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
