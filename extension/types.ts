// Data shapes from PLAN.md section 3. The server's Pydantic models mirror these.
export type Comment = {
  id: string;
  parentId: string | null;
  author: string;
  text: string;
  createdAt?: string;
};

export type Thread = {
  source: string;
  url?: string;
  title: string;
  /** Text of the root post, when it has one. An addition to the plan's shape. */
  body?: string;
  comments: Comment[];
  truncated: boolean;
};

export type Node = {
  id: string;
  kind: "claim" | "comment" | "user";
  text: string;
  tau: number;
  enabled: boolean;
  /** Comment ids merged into this node as near-duplicates (PLAN.md 4.3). */
  members?: string[];
};

export type Edge = {
  from: string;
  to: string;
  polarity: "support" | "attack";
  w: number;
  rationale: string;
};

export type Graph = {
  claimId: string;
  nodes: Node[];
  edges: Edge[];
  dropped: { id: string; reason: string }[];
};
