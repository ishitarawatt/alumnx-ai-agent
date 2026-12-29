/**
 * A cheap, deterministic check on the answers that do the most damage when wrong. Every fee,
 * date, time, phone number, email and link in a reply must appear in what the tools returned
 * (or in what the user said). It costs no tokens and catches the errors a visitor would act on.
 */
const MONTH = "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec";

const PATTERNS: RegExp[] = [
  /(?:₹|rs\.?\s?|inr\s?)\s?\d[\d,]*(?:\.\d+)?/gi,
  /\d+(?:\.\d+)?\s?(?:%|lpa\b)/gi,
  new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s(?:${MONTH})[a-z]*\\b`, "gi"),
  new RegExp(`\\b(?:${MONTH})[a-z]*\\s\\d{1,2}(?:st|nd|rd|th)?\\b`, "gi"),
  /\b\d{1,2}(?::\d{2})?\s?(?:am|pm)\b/gi,
  /\+?\d[\d\s-]{8,}\d/g,
  /[\w.+-]+@[\w-]+\.[\w.]+\w/g,
  /https?:\/\/[^\s)*_]+[^\s)*_.,]/g,
];

const squash = (s: string) => s.toLowerCase().replace(/[\s,-]+/g, "");

/** "January 18th", "18 Jan" and "Jan 18" all become "18jan". */
function normalise(fact: string): string {
  const text = fact.toLowerCase();
  const month = new RegExp(`(${MONTH})[a-z]*`).exec(text)?.[1];
  const day = /\d{1,2}/.exec(text)?.[0];
  if (month && day && /^[\sa-z\d]+$/.test(text)) return `${Number(day)}${month}`;
  return squash(text).replace(/^(rs\.?|inr)/, "₹").replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
}

export function hardFacts(text: string): string[] {
  return PATTERNS.flatMap((p) => text.match(p) ?? []).map((f) => f.trim());
}

export function unsupportedFacts(answer: string, evidence: string): string[] {
  const known = new Set(hardFacts(evidence).map(normalise));
  const plain = squash(evidence).replace(/https?:\/\/(www\.)?/g, "");
  return [...new Set(hardFacts(answer))].filter((fact) => {
    const key = normalise(fact);
    if (known.has(key)) return false;
    // "9 PM" is supported by "8:30 to 9 PM", and "9" by "9 to 10 PM IST".
    const hour = /^(\d{1,2}(?::\d{2})?)(am|pm)$/.exec(key);
    if (hour) return !new RegExp(`\\b${hour[1]}\\s?(?:${hour[2]}|to\\s\\d{1,2}(?::\\d{2})?\\s?${hour[2]})`, "i").test(evidence);
    // The document writes 1,25,000 without a rupee sign in places.
    return !plain.includes(key.replace(/^₹/, ""));
  });
}
