/**
 * A cheap, deterministic check on the answers that do the most damage when wrong. Every fee,
 * date, time, phone number, email and link in a reply must appear in what the tools returned
 * or in the chat. Prices are stricter: they must be in the document or the tool results, and next
 * to the right program. It costs no tokens and catches the errors a visitor would act on.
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
    // Whole numbers only: "25,000" must not support "₹5,000", nor "18 Jan" support "8 Jan".
    // The rupee sign is optional because the document writes 1,25,000 without one in places.
    const amount = /^₹?(\d+(?:\.\d+)?)(%|lpa)?$/.exec(key);
    if (amount && amount[1].length < 10) {
      const end = amount[2] ? `\\s?${amount[2]}` : "(?!\\d|\\.\\d)";
      return !new RegExp(`(?<![\\d.])${amount[1].replace(".", "\\.")}${end}`, "i").test(evidence.replace(/(?<=\d),(?=\d)/g, ""));
    }
    if (/^\d{1,2}[a-z]{3}$/.test(key)) return !new RegExp(`(?<!\\d)${key}`).test(plain);
    return !plain.includes(key.replace(/^₹/, ""));
  });
}

export type Plan = { name: string; mention: RegExp; amounts: string[] };

const PLAN_NAMES: [string, RegExp][] = [
  ["Standard", /\bstandard\b/i],
  ["With Placement Support", /\bplacement\b/i],
  ["Personalised AI Mentorship", /\bmentorship\b/i],
];
const MONEY = /(?:₹|\brs\.?|\binr)\s?\d[\d,]*(?:\.\d+)?/gi;
const MONEY_OR_PERCENT = /(?:₹|\brs\.?|\binr)\s?\d[\d,]*(?:\.\d+)?|\d+(?:\.\d+)?\s?%/gi;

/** Reads each program's fees from the fee table in the document, so there is no second list to keep in step. */
export function readPlans(markdown: string): Plan[] {
  const rows = markdown.split("\n").filter((l) => l.startsWith("|") && l.includes("₹")).map((l) => l.split("|").slice(1, -1));
  return PLAN_NAMES.flatMap(([name, mention]) => {
    const row = rows.find((cells) => mention.test(cells[0]) && cells.at(-1)!.includes("₹"));
    return row ? [{ name, mention, amounts: (row.at(-1)!.match(MONEY) ?? []).map(normalise) }] : [];
  });
}

/** Lines and sentences, without breaking at "Rs. 500" or "incl. GST". */
const sentences = (text: string) => text.replace(/\b(rs|inr|incl|excl)\./gi, "$1").split(/\n|(?<=[.!?;])\s+/);

/**
 * A real fee on the wrong program, such as "Standard is ₹25,000". Programs and fees are paired in the
 * order they appear. A sentence where the counts differ is left alone, because the pairing is a guess.
 */
export function feesOnWrongPlan(answer: string, plans: Plan[]): string[] {
  return sentences(answer).flatMap((sentence) => {
    // "Everything in Standard, plus ..." describes another plan
    const text = sentence.replace(/\b(?:everything in|all of|than|unlike|compared (?:to|with)|over|from|beyond)\s+(?:the\s+)?\*?standard/gi, "");
    const named = plans
      .map((plan) => ({ plan, at: text.search(plan.mention) }))
      .filter((m) => m.at >= 0)
      .sort((a, b) => a.at - b.at)
      .map((m) => m.plan);
    const priced = (text.match(MONEY) ?? []).flatMap((money) => {
      const plan = plans.find((p) => p.amounts.includes(normalise(money)));
      return plan ? [{ money, plan }] : [];
    });
    const owners = [...new Set(priced.map((p) => p.plan))];
    if (named.length !== owners.length) return [];
    return owners.flatMap((owner, i) =>
      owner === named[i] ? [] : [`${priced.find((p) => p.plan === owner)!.money} is the fee for "${owner.name}", not "${named[i].name}"`],
    );
  });
}

/**
 * Prices and discounts that only the visitor mentioned. "Yes, you get 90% off" must not pass because the
 * visitor typed 90%. Saying no to one ("I can't confirm the 90% discount") is fine.
 */
export function pricesOnlyTheUserSaid(answer: string, trusted: string): string[] {
  return sentences(answer).flatMap((sentence) => {
    if (!/\b(?:fees?|costs?|price[ds]?|charges?|pay|discount\w*|off|plans?|programs?|accelerator|mentorship)\b/i.test(sentence)) return [];
    if (/\b(?:salary|stipend|ctc|jobs?|roles?)\b/i.test(sentence)) return [];
    if (/\b(?:no|not|never|cannot|nahi|nahin)\b|n['’]t\b|instead of|rather than/i.test(sentence)) return [];
    return unsupportedFacts((sentence.match(MONEY_OR_PERCENT) ?? []).join("\n"), trusted);
  });
}
