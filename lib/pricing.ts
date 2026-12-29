/**
 * Gemini list prices in USD per 1M tokens (paid tier, standard).
 * Source: https://ai.google.dev/gemini-api/docs/pricing, checked 29 Dec 2026.
 *
 * Prices are dated because Gemini 3.8 Flash doubles on 1 Jan 2027, in the middle of this
 * project. A single hard-coded price would have been wrong on one side of that date.
 */
type Price = { from: string; input: number; cached: number; output: number };

const PRICES: Record<string, Price[]> = {
  "gemini-3.8-flash": [
    { from: "2026-01-01", input: 0.75, cached: 0.075, output: 3.75 },
    { from: "2027-01-01", input: 1.5, cached: 0.15, output: 7.5 },
  ],
  "gemini-3.5-flash-lite": [{ from: "2026-01-01", input: 0.3, cached: 0.03, output: 2.5 }],
  "gemini-embedding-2": [{ from: "2026-01-01", input: 0.2, cached: 0.2, output: 0 }],
};

export type TokenCounts = {
  inputTokens: number;
  /** Part of inputTokens that was served from cache. */
  cachedTokens: number;
  /** Includes thinking tokens, which Gemini bills as output. */
  outputTokens: number;
};

export function priceFor(model: string, at = new Date()): Price | null {
  const day = at.toISOString().slice(0, 10);
  return PRICES[model]?.filter((p) => p.from <= day).at(-1) ?? null;
}

/** Returns null for a model without a listed price, so an unknown cost never shows as zero. */
export function costUsd(model: string, t: TokenCounts, at = new Date()): number | null {
  const p = priceFor(model, at);
  if (!p) return null;
  const fresh = Math.max(0, t.inputTokens - t.cachedTokens);
  return (fresh * p.input + t.cachedTokens * p.cached + t.outputTokens * p.output) / 1_000_000;
}
