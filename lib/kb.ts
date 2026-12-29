import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { config } from "./config";
import { query } from "./db";
import { embed, type UsageMeter } from "./llm";

export type Chunk = { id: string; title: string; text: string };

const MAX_CHUNK = 1600;

/**
 * Splits the document at its own headings, because each section already answers one kind of
 * question. Long tables are split between rows with the header repeated, so a row never loses
 * the column names that give it meaning.
 */
export function chunkMarkdown(markdown: string): Chunk[] {
  const chunks: Chunk[] = [];
  const path: string[] = [];
  let lines: string[] = [];

  const flush = () => {
    const text = lines.join("\n").trim();
    lines = [];
    if (!text) return;
    const title = path.filter(Boolean).join(" > ");
    for (const part of splitLong(text)) {
      chunks.push({ id: `kb-${chunks.length + 1}`, title, text: part });
    }
  };

  for (const line of markdown.split("\n")) {
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (!heading) {
      lines.push(line);
      continue;
    }
    flush();
    const level = heading[1].length;
    path.length = level - 1;
    path[level - 1] = heading[2].trim();
  }
  flush();
  return chunks;
}

function splitLong(text: string): string[] {
  if (text.length <= MAX_CHUNK) return [text];
  const parts: string[] = [];
  let current: string[] = [];
  let tableHead: string[] = [];
  const lines = text.split("\n");
  for (const [i, line] of lines.entries()) {
    const isRow = line.startsWith("|");
    if (isRow && lines[i + 1]?.startsWith("| ---")) tableHead = [line, lines[i + 1]];
    if (!isRow) tableHead = [];
    if (current.length && current.join("\n").length + line.length > MAX_CHUNK) {
      parts.push(current.join("\n").trim());
      current = isRow && !tableHead.includes(line) ? [...tableHead] : [];
    }
    current.push(line);
  }
  if (current.join("").trim()) parts.push(current.join("\n").trim());
  return parts;
}

const STOP = new Set(
  "a an and are as at be by can do does for from has have how i in is it me my of on or our please tell that the their there this to us was we what when where which who will with you your about".split(" "),
);
/** Words visitors use that the document does not. */
const ALIASES: Record<string, string[]> = {
  cost: ["fee"], price: ["fee"], charge: ["fee"], pay: ["fee", "paid"], expensive: ["fee"],
  course: ["program"], cohort: ["program", "accelerator"], batch: ["program", "accelerator"],
  timing: ["session", "live"], owner: ["founder"], ceo: ["founder"], teacher: ["instructor"],
  syllabus: ["curriculum"], topic: ["curriculum"], hackathon: ["hunt"], competition: ["hunt"],
  alumni: ["storie"], testimonial: ["storie"], review: ["storie"], located: ["office", "address"], location: ["office", "address"],
  fresher: ["student"], guarantee: ["promise"], stipend: ["paid", "internship"],
};

export function tokenise(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9₹]+/g) ?? [])
    .filter((w) => !STOP.has(w))
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
}

type Index = { chunks: Chunk[]; terms: Map<string, number>[]; lengths: number[]; df: Map<string, number> };

function buildIndex(chunks: Chunk[]): Index {
  const df = new Map<string, number>();
  const lengths: number[] = [];
  const terms = chunks.map((chunk) => {
    // The heading path counts twice: it is the best short description of the section.
    const words = tokenise(`${chunk.title} ${chunk.title} ${chunk.text}`);
    lengths.push(words.length);
    const counts = new Map<string, number>();
    for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1);
    for (const w of counts.keys()) df.set(w, (df.get(w) ?? 0) + 1);
    return counts;
  });
  return { chunks, terms, lengths, df };
}

/** BM25 keyword ranking. Strong on names, fees and dates, which embeddings tend to blur. */
export function keywordRank(index: Index, question: string): number[] {
  const words = new Set(tokenise(question).flatMap((w) => [w, ...(ALIASES[w] ?? [])]));
  const average = index.lengths.reduce((a, b) => a + b, 0) / index.lengths.length;
  return index.chunks
    .map((_, i) => {
      let score = 0;
      for (const w of words) {
        const tf = index.terms[i].get(w) ?? 0;
        if (!tf) continue;
        const df = index.df.get(w) ?? 0;
        const idf = Math.log(1 + (index.chunks.length - df + 0.5) / (df + 0.5));
        score += (idf * tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * index.lengths[i]) / average));
      }
      return { i, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((r) => r.i);
}

/** Reciprocal rank fusion: rewards sections that both rankings like, with no score tuning. */
export function fuse(rankings: number[][], limit: number): number[] {
  const scores = new Map<number, number>();
  for (const ranking of rankings) {
    ranking.slice(0, 20).forEach((id, rank) => scores.set(id, (scores.get(id) ?? 0) + 1 / (60 + rank)));
  }
  return [...scores].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id]) => id);
}

let index: Index | undefined;
export function knowledgeBase(): Index {
  index ??= buildIndex(chunkMarkdown(readFileSync(join(process.cwd(), "kb", "alumnx.md"), "utf8")));
  return index;
}

const embeddingText = (c: Chunk) => `title: ${c.title} | text: ${c.text}`;
const hashOf = (c: Chunk) => createHash("sha256").update(embeddingText(c)).digest("hex");

let vectors: Promise<number[][]> | undefined;
/**
 * Section vectors are keyed by a hash of their text. Editing the document re-embeds only the
 * sections that changed, on the next question, with no separate ingest step to forget.
 */
function chunkVectors(): Promise<number[][]> {
  vectors ??= loadVectors().catch((error) => {
    vectors = undefined;
    throw error;
  });
  return vectors;
}

async function loadVectors(): Promise<number[][]> {
  const { chunks } = knowledgeBase();
  const saved = new Map(
    (await query<{ hash: string; vector: number[] }>("SELECT hash, vector FROM kb_vectors WHERE model = $1", [config.embedModel])).map(
      (r) => [r.hash, r.vector],
    ),
  );
  const missing = chunks.filter((c) => !saved.has(hashOf(c)));
  if (missing.length) {
    const fresh = await embed(missing.map(embeddingText));
    for (const [i, chunk] of missing.entries()) {
      saved.set(hashOf(chunk), fresh[i]);
      await query("INSERT INTO kb_vectors (hash, model, vector) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [
        hashOf(chunk),
        config.embedModel,
        JSON.stringify(fresh[i]),
      ]);
    }
  }
  return chunks.map((c) => saved.get(hashOf(c))!);
}

function cosine(a: number[], b: number[]) {
  let dot = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    x += a[i] * a[i];
    y += b[i] * b[i];
  }
  return dot / (Math.sqrt(x * y) || 1);
}

export async function searchKnowledgeBase(question: string, usage?: UsageMeter, limit = 6): Promise<Chunk[]> {
  const kb = knowledgeBase();
  const rankings = [keywordRank(kb, question)];
  try {
    const all = await chunkVectors();
    const [q] = await embed([`task: search result | query: ${question}`], usage);
    rankings.push(all.map((v, i) => ({ i, s: cosine(q, v) })).sort((a, b) => b.s - a.s).map((r) => r.i));
  } catch (error) {
    // Search by meaning is a bonus. If the embedding call fails, keywords still answer most questions.
    console.warn("Embedding search unavailable, using keywords only:", (error as Error).message);
  }
  return fuse(rankings, limit).map((i) => kb.chunks[i]);
}
