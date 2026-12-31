"""Mirrors extension/types.ts (PLAN.md section 3)."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Comment(BaseModel):
    id: str
    parentId: str | None
    author: str
    text: str = Field(max_length=20_000)
    createdAt: str | None = None


class Thread(BaseModel):
    source: str
    url: str | None = None
    title: str
    # Text of the root post, when it has one. An addition to the plan's shape.
    body: str | None = Field(default=None, max_length=20_000)
    comments: list[Comment] = Field(max_length=150)
    truncated: bool


class Node(BaseModel):
    id: str
    kind: Literal["claim", "comment", "user"]
    text: str
    tau: float = Field(ge=0, le=1)
    enabled: bool = True
    members: list[str] | None = None


class Edge(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_: str = Field(alias="from")
    to: str
    polarity: Literal["support", "attack"]
    w: float = Field(ge=0, le=1)
    rationale: str


class Dropped(BaseModel):
    id: str
    reason: str


class Argument(BaseModel):
    """A general argument and the comments that make it. An addition to the plan's shapes."""
    title: str
    side: Literal["for", "against"]
    members: list[str]


class Graph(BaseModel):
    claimId: str
    nodes: list[Node]
    edges: list[Edge]
    dropped: list[Dropped]
    arguments: list[Argument] | None = None
    points: dict[str, str] | None = None
