import { isMock, mockSearch } from "./mock";
// Retrieval: Exa search API (free tier). Returns full page text so we can
// split it into passages ourselves and control ranking and citations.
export interface ExaResult {
  url: string;
  title: string;
  publishedDate?: string;
  text?: string;
  highlights?: string[];
}

export interface ExaSearchOptions {
  query: string;
  numResults?: number;
  includeDomains?: string[];
  excludeDomains?: string[];
  startPublishedDate?: string;
  text?: boolean;
  maxCharacters?: number;
  highlights?: boolean;
}

export async function exaSearch(opts: ExaSearchOptions): Promise<{ results: ExaResult[]; costUsd: number }> {
  if (isMock()) return mockSearch(opts);
  const key = process.env.EXA_API_KEY;
  if (!key) throw new Error("EXA_API_KEY is not set. Add it to .env.local.");
  const body: Record<string, unknown> = {
    query: opts.query,
    type: "auto",
    numResults: opts.numResults ?? 5,
  };
  if (opts.includeDomains?.length) body.includeDomains = opts.includeDomains;
  else if (opts.excludeDomains?.length) body.excludeDomains = opts.excludeDomains;
  if (opts.startPublishedDate) body.startPublishedDate = opts.startPublishedDate;
  const contents: Record<string, unknown> = {};
  if (opts.text !== false) contents.text = { maxCharacters: opts.maxCharacters ?? 12000 };
  if (opts.highlights) contents.highlights = true;
  body.contents = contents;

  const res = await fetch("https://api.exa.ai/search", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => "");
    throw new Error(`Exa search failed (${res.status}): ${msg.slice(0, 200)}`);
  }
  const data = (await res.json()) as {
    results?: ExaResult[];
    costDollars?: { total?: number };
  };
  return { results: data.results ?? [], costUsd: data.costDollars?.total ?? 0 };
}
