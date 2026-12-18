// Source vetting is done in code, not left to the model.
// Tier 1 = the company's own announcements, docs and model cards (primary).
// Tier 2 = a short allowlist of reputable outlets and independent evaluators.
// Tier 3 = any other web page (added 18 Dec after evals showed the allowlist cut coverage).
//          Ranked lower, labelled "Web" in the UI, and still checked claim by claim.
// Blocked = social media, forums and video sites, plus domains rejected in the review queue.

export type Tier = 1 | 2 | 3;
export type Company = "Anthropic" | "OpenAI" | "Google" | "Open models" | "Other";

export interface SourceRule {
  domain: string; // hostname, optionally with a path prefix, e.g. "huggingface.co/blog"
  tier: Tier;
  company?: Company;
  independent?: boolean; // independent evaluator (benchmarks), shown side by side with self-reported numbers
  label: string;
}

export const SOURCE_RULES: SourceRule[] = [
  // Tier 1: primary
  { domain: "anthropic.com", tier: 1, company: "Anthropic", label: "Anthropic" },
  { domain: "claude.com", tier: 1, company: "Anthropic", label: "Anthropic" },
  { domain: "platform.claude.com", tier: 1, company: "Anthropic", label: "Anthropic docs" },
  { domain: "docs.claude.com", tier: 1, company: "Anthropic", label: "Anthropic docs" },
  { domain: "support.claude.com", tier: 1, company: "Anthropic", label: "Anthropic help" },
  { domain: "openai.com", tier: 1, company: "OpenAI", label: "OpenAI" },
  { domain: "platform.openai.com", tier: 1, company: "OpenAI", label: "OpenAI docs" },
  { domain: "help.openai.com", tier: 1, company: "OpenAI", label: "OpenAI help" },
  { domain: "blog.google", tier: 1, company: "Google", label: "Google" },
  { domain: "deepmind.google", tier: 1, company: "Google", label: "Google DeepMind" },
  { domain: "ai.google.dev", tier: 1, company: "Google", label: "Google AI docs" },
  { domain: "developers.googleblog.com", tier: 1, company: "Google", label: "Google Developers" },
  { domain: "ai.meta.com", tier: 1, company: "Open models", label: "Meta AI" },
  { domain: "mistral.ai", tier: 1, company: "Open models", label: "Mistral" },
  { domain: "qwenlm.github.io", tier: 1, company: "Open models", label: "Qwen" },
  { domain: "qwen.ai", tier: 1, company: "Open models", label: "Qwen" },
  { domain: "api-docs.deepseek.com", tier: 1, company: "Open models", label: "DeepSeek docs" },
  { domain: "huggingface.co/blog", tier: 1, company: "Open models", label: "Hugging Face" },
  { domain: "arxiv.org", tier: 1, label: "arXiv paper" },

  // Tier 2: trusted coverage and independent evaluators
  { domain: "artificialanalysis.ai", tier: 2, independent: true, label: "Artificial Analysis" },
  { domain: "lmarena.ai", tier: 2, independent: true, label: "LMArena" },
  { domain: "epoch.ai", tier: 2, independent: true, label: "Epoch AI" },
  { domain: "simonwillison.net", tier: 2, label: "Simon Willison" },
  { domain: "theverge.com", tier: 2, label: "The Verge" },
  { domain: "techcrunch.com", tier: 2, label: "TechCrunch" },
  { domain: "arstechnica.com", tier: 2, label: "Ars Technica" },
  { domain: "reuters.com", tier: 2, label: "Reuters" },
  { domain: "wired.com", tier: 2, label: "Wired" },
  { domain: "technologyreview.com", tier: 2, label: "MIT Technology Review" },
  { domain: "axios.com", tier: 2, label: "Axios" },
  { domain: "venturebeat.com", tier: 2, label: "VentureBeat" },
];

export const COMPANIES: Company[] = ["Anthropic", "OpenAI", "Google", "Open models"];

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** Match a URL against the rules (plus any domains approved in the review queue). */
export function classify(url: string, approved: string[] = []): SourceRule | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\./, "");
  const hostPath = host + u.pathname;
  // Longest match wins, so "huggingface.co/blog" beats a plain host rule.
  const matches = SOURCE_RULES.filter((r) => {
    if (r.domain.includes("/")) return hostPath.startsWith(r.domain);
    return host === r.domain || host.endsWith("." + r.domain);
  }).sort((a, b) => b.domain.length - a.domain.length);
  if (matches[0]) return matches[0];
  const a = approved.find((d) => host === d || host.endsWith("." + d));
  if (a) return { domain: a, tier: 2, label: a };
  return null;
}

// Never used as sources: user posts, social media and video pages.
export const BLOCKED_DOMAINS = [
  "reddit.com", "x.com", "twitter.com", "facebook.com", "instagram.com", "threads.net", "linkedin.com",
  "quora.com", "youtube.com", "tiktok.com", "pinterest.com", "news.ycombinator.com", "digg.com",
];

/** Like classify, but any non-blocked page becomes a Tier 3 web source. */
export function classifyOpen(url: string, approved: string[] = [], rejected: string[] = []): SourceRule | null {
  const known = classify(url, approved);
  if (known) return known;
  const host = hostOf(url);
  if (!host) return null;
  const blocked = [...BLOCKED_DOMAINS, ...rejected].some((d) => host === d || host.endsWith("." + d));
  if (blocked) return null;
  return { domain: host, tier: 3, label: host };
}

export function tier1Domains(company?: Company): string[] {
  return SOURCE_RULES.filter((r) => r.tier === 1 && (!company || r.company === company)).map((r) => r.domain);
}
export function allAllowedDomains(approved: string[] = []): string[] {
  return [...SOURCE_RULES.map((r) => r.domain), ...approved];
}
