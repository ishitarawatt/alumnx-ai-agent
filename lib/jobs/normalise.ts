import type { Job } from "../types";

/** Turns whatever the portal returns (structured data, JSON text or plain text) into one Job shape. */
type Loose = Record<string, unknown>;

const FIELDS = {
  title: ["title", "job_title", "jobtitle", "role", "position", "name"],
  company: ["company", "company_name", "companyname", "employer", "organization", "organisation"],
  location: ["location", "job_location", "locations", "city"],
  description: ["description", "job_description", "jobdescription", "summary", "details", "content"],
  skills: ["skills", "required_skills", "key_skills", "matched_skills", "tags", "technologies"],
  url: ["job_link", "joblink", "job_url", "joburl", "link", "url", "portal_url", "apply_link", "apply_url", "applylink", "application_link"],
  experience: ["experience", "experience_required", "years_of_experience", "min_experience"],
};

function pick(row: Loose, names: string[]): unknown {
  const keys = new Map(Object.keys(row).map((k) => [k.toLowerCase(), k]));
  for (const name of names) {
    const key = keys.get(name);
    if (key && row[key] !== null && row[key] !== "") return row[key];
  }
}

const asText = (v: unknown): string => {
  if (v === undefined || v === null) return "";
  if (Array.isArray(v)) return v.map(asText).filter(Boolean).join(", ");
  if (typeof v === "object") return asText((v as Loose).name ?? (v as Loose).title ?? "");
  return String(v).trim();
};

const asList = (v: unknown): string[] =>
  (Array.isArray(v) ? v.map(asText) : asText(v).split(/[,;|]/)).map((s) => s.trim()).filter(Boolean);

export function safeUrl(value: string): string {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : "";
  } catch {
    return "";
  }
}

/** Reads "0 to 2 years", "3-5 yrs", "5+ years" and "minimum 4 years". */
export function parseYears(text: string): { minYears: number | null; maxYears: number | null } {
  const range = /(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})\s*\+?\s*(?:years?|yrs?)/i.exec(text);
  if (range) return { minYears: Number(range[1]), maxYears: Number(range[2]) };
  const atLeast = /(\d{1,2})\s*\+?\s*(?:years?|yrs?)/i.exec(text);
  if (atLeast) return { minYears: Number(atLeast[1]), maxYears: null };
  if (/\bfreshers?\b|no experience|experience is no bar/i.test(text)) return { minYears: 0, maxYears: null };
  return { minYears: null, maxYears: null };
}

function toJob(row: Loose): Job | null {
  const title = asText(pick(row, FIELDS.title));
  const url = safeUrl(asText(pick(row, FIELDS.url)));
  if (!title || !url) return null;
  const description = asText(pick(row, FIELDS.description));
  const stated = pick(row, FIELDS.experience);
  const experience = typeof stated === "number" ? `${stated} years` : asText(stated);
  const fromField = parseYears(/^\d+(\s*(-|–|to)\s*\d+)?\+?$/.test(experience) ? `${experience} years` : experience);
  return {
    title,
    company: asText(pick(row, FIELDS.company)) || "Company not stated",
    location: asText(pick(row, FIELDS.location)),
    description,
    skills: asList(pick(row, FIELDS.skills)),
    url,
    ...(fromField.minYears === null ? parseYears(description) : fromField),
  };
}

function rowsIn(value: unknown): Loose[] {
  if (Array.isArray(value)) return value.flatMap(rowsIn);
  if (value && typeof value === "object") {
    const row = value as Loose;
    if (pick(row, FIELDS.title) && pick(row, FIELDS.url)) return [row];
    return Object.values(row).flatMap(rowsIn);
  }
  return [];
}

/** Handles "Title: ... Company: ... Link: ..." and markdown lists, one job per link. */
function rowsInText(text: string): Loose[] {
  return text
    .split(/\n\s*\n|\n(?=\s*(?:\d+[.)]|#{1,4}|-{3,})\s)/)
    .filter((block) => /https?:\/\//.test(block))
    .map((block) => {
      const field = (names: string) => new RegExp(`(?:^|\\n)[\\s*_\\-•\\d.)]*(?:${names})[*_]*\\s*[:：][*_]*\\s*(.+)`, "i").exec(block)?.[1].replace(/[*_]/g, "").trim();
      const firstLine = block.split("\n").map((l) => l.replace(/^[\s#*\-•\d.)]+/, "").replace(/[*_]/g, "").trim()).find(Boolean) ?? "";
      const linked = /\[([^\]]+)\]\(https?:/.exec(block)?.[1];
      const [title, company] = (field("job title|title|role|position") ?? linked ?? firstLine).split(/\s+(?:at|@|\||—)\s+/);
      return {
        title,
        company: field("company|organi[sz]ation|employer") ?? company,
        location: field("location|city"),
        skills: field("skills|tags|key skills"),
        experience: field("experience"),
        description: field("description|summary|about") ?? block,
        url: /https?:\/\/[^\s)\]>"]+/.exec(block)?.[0],
      };
    });
}

export function extractJobs(result: unknown): Job[] {
  const { structuredContent, content } = result as { structuredContent?: unknown; content?: { type: string; text?: string }[] };
  let rows = rowsIn(structuredContent);
  if (!rows.length) {
    for (const part of content ?? []) {
      if (part.type !== "text" || !part.text) continue;
      try {
        rows.push(...rowsIn(JSON.parse(part.text)));
      } catch {
        rows.push(...rowsInText(part.text));
      }
    }
  }
  return dedupe(rows.map(toJob).filter((j): j is Job => j !== null));
}

/** The same opening is often posted twice under different links. */
export function dedupe(jobs: Job[]): Job[] {
  const seen = new Set<string>();
  return jobs.filter((job) => {
    const byName = `${job.title}|${job.company}`.toLowerCase().replace(/[^a-z0-9|]/g, "");
    if (seen.has(job.url) || seen.has(byName)) return false;
    seen.add(job.url).add(byName);
    return true;
  });
}
