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
  /** Comment ids merged into this node: they make one argument to one target. */
  members?: string[];
};

export type Edge = {
  from: string;
  to: string;
  polarity: "support" | "attack";
  w: number;
  rationale: string;
};

/** A general argument and the comments that make it. An addition to the plan's shapes. */
export type Argument = { title: string; side: "for" | "against"; members: string[] };

export type Graph = {
  claimId: string;
  nodes: Node[];
  edges: Edge[];
  dropped: { id: string; reason: string }[];
  arguments?: Argument[];
  /** What each comment argues, in one sentence, by comment id. */
  points?: Record<string, string>;
};
