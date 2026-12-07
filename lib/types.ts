import type { Tier } from "./sources";

export interface Source {
  id: string; // S1, S2...
  url: string;
  title: string;
  label: string; // publisher label, e.g. "Anthropic"
  tier: Tier;
  independent?: boolean;
  publishedDate?: string;
}

export interface Passage {
  id: string; // P1, P2...
  sourceId: string;
  text: string;
}

export type CardKind =
  | "what_happened"
  | "how_it_differs"
  | "comparison"
  | "context"
  | "why_it_matters"
  | "still_unclear";

export interface Point {
  text: string;
  passage_ids: string[];
  synthesis: boolean; // Huginn's own interpretation, labeled in the UI
  // Filled in by checks/verification:
  verdict?: "supported" | "partial" | "unsupported" | "not_checked";
  issues?: string[];
}

export interface Card {
  kind: CardKind;
  heading: string;
  lede: string;
  lede_passage_ids: string[];
  points: Point[];
  suggested_questions: string[];
  disagreement?: boolean;
}

export interface Conflict {
  topic: string;
  claims: { text: string; passage_ids: string[] }[];
  handling: "primary_source_wins" | "show_both";
}

export interface LearningPath {
  id: string;
  question: string;
  status: "ok" | "insufficient_sources" | "demo";
  title: string;
  cards: Card[];
  recap: string[];
  conflicts: Conflict[];
  sources: Source[];
  passages: Passage[];
  meta: {
    model: string;
    createdAt: string;
    costUsd: number;
    ms: number;
    removedClaims: number;
    checkedClaims: number;
    cached?: boolean;
    runId?: string;
    promptVersion?: number;
    focus?: string;
    skipped?: string[];
  };
}

export type ProgressEvent =
  | { type: "step"; step: string; detail?: string }
  | { type: "done"; path: LearningPath }
  | { type: "error"; message: string; code?: string; runId?: string };

export interface FollowupAnswer {
  question: string;
  can_answer: boolean;
  points: Point[];
  costUsd: number;
}
