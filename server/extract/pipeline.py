"""Thread -> Graph (PLAN.md 4.2 and 4.3). Knows nothing about particular sites."""

from concurrent.futures import ThreadPoolExecutor
from typing import Literal, NamedTuple

from pydantic import BaseModel

from . import prompts
from .llm import LLMReplyError, Provider
from .schemas import Comment, Dropped, Edge, Graph, Node, Thread

# Small batches run side by side: the wait is the longest reply, not the sum.
BATCH = 5
WORKERS = 24
# Characters kept of each comment above the parent. The parent is given in full.
CONTEXT = 300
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


def _classify(provider, claim, by_id, ids: list[str]) -> dict[str, Result]:
    """Every comment against its parent and against the claim, in one round of calls."""
    def one(batch: list[str]):
        items = []
        for i in batch:
            comment, chain = by_id[i], _ancestors(by_id, by_id[i])
            items.append({
                "id": i,
                "earlier": [by_id[a].text[:CONTEXT] for a in chain[:-1]],
                "parent": by_id[comment.parentId].text if comment.parentId else None,
                "comment": comment.text,
            })

        def problem(reply):
            got = sorted(r.id for r in reply.results)
            if got != sorted(batch):
                return f"expected one result for each of {len(batch)} ids, got {len(got)}"

        payload = {"claim": claim, "comments": items}
        return _ask(provider, prompts.RELATIONS, payload, Classifications, problem).results

    batches = [ids[i : i + BATCH] for i in range(0, len(ids), BATCH)]
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        return {r.id: r for results in pool.map(one, batches) for r in results}


def _place(provider, claim, comments: list[Comment]) -> dict[str, Placed]:
    """Give each relevant comment exactly one target (PLAN.md 4.2): its parent if that is
    in the graph and they are related, otherwise the claim, otherwise none."""
    by_id = {c.id: c for c in comments}
    # In thread order, so a batch tends to share its ancestors.
    results = _classify(provider, claim, by_id, list(by_id))
    placed: dict[str, Placed] = {}
    for i in sorted(by_id, key=lambda i: len(_ancestors(by_id, by_id[i]))):  # parents first
        parent, result = by_id[i].parentId, results[i]
        if parent in placed and result.to_parent != "none":
            placed[i] = Placed(parent, result.to_parent, result.rationale)
        elif result.to_claim != "none":
            placed[i] = Placed(CLAIM_ID, result.to_claim, result.rationale)
    return placed


def _duplicates(provider, claim, comments, placed: dict[str, Placed]) -> dict[str, list[str]]:
    """Near-duplicates under one target with one polarity: {kept id: all member ids}."""
    siblings: dict[tuple[str, str], list[str]] = {}
    for c in comments:
        if c.id in placed:
            siblings.setdefault(placed[c.id][:2], []).append(c.id)
    offered = [ids for ids in siblings.values() if len(ids) > 1]
    if not offered:
        return {}

    text = {c.id: c.text for c in comments}
    payload = {"claim": claim, "groups": [[{"id": i, "text": text[i]} for i in g] for g in offered]}
    reply = _ask(provider, prompts.DUPLICATES, payload, DuplicateGroups)
    position = {c.id: n for n, c in enumerate(comments)}
    # Only true siblings are ever merged, each once: a set that spans targets or sides is
    # split, unknown ids are ignored, and an id already merged is not merged again.
    merged, used = {}, set()
    for group in reply.groups:
        for side in offered:
            members = sorted((set(group) & set(side)) - used, key=position.get)
            if len(members) > 1:
                merged[members[0]] = members
                used.update(members)
    return merged


def extract(thread: Thread, claim: str, provider: Provider, root_id: str | None = None) -> Graph:
    # The model sees the comments numbered from 1: long site ids are easily miscopied.
    real = {str(n): c.id for n, c in enumerate(thread.comments, 1)}
    number = {c.id: str(n) for n, c in enumerate(thread.comments, 1)}
    comments = [c.model_copy(update={"id": number[c.id], "parentId": number.get(c.parentId)})
                for c in _subtree(thread, root_id)]
    placed = _place(provider, claim, comments)
    merged = _duplicates(provider, claim, comments, placed)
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
