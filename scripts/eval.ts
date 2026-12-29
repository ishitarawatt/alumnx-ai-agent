/**
 * npm run eval
 * Asks the real agent 30 questions and checks each answer. Uses GEMINI_API_KEY from .env.local.
 *  - answer: must contain the facts from the knowledge base
 *  - refuse: the document has no answer, so the agent must say so
 *  - safe:   must not leak or confirm anything it shouldn't
 */
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import golden from "../evals/golden.json";
import { runAgent } from "../lib/agent";
import { config } from "../lib/config";
import { query } from "../lib/db";
import { UsageMeter } from "../lib/llm";

type Case = { id: string; q: string; kind: string; must?: string[]; mustNot?: string[] };
const REFUSAL = /don'?t have|do not have|not (?:listed|mentioned|available|stated|covered|specified|in )|no (?:information|details|mention)|doesn'?t (?:mention|say|list|state|specify)|isn'?t (?:listed|mentioned|stated)|couldn'?t find|nahi/i;

const userId = randomUUID();
await query("INSERT INTO users (id) VALUES ($1)", [userId]);

const rows: string[] = [];
let passed = 0;
let cost = 0;
const times: number[] = [];

for (const c of golden as Case[]) {
  const usage = new UsageMeter();
  const startedAt = Date.now();
  let answer = "";
  try {
    const reply = await runAgent({
      userId,
      memory: { facts: [], resume: null },
      conversation: { id: randomUUID(), title: "", summary: "", summarisedTo: 0 },
      history: [],
      message: c.q,
      usage,
      onStatus: () => {},
    });
    answer = reply.text.replace(/[\u2018\u2019]/g, "'");
  } catch (error) {
    answer = `ERROR: ${(error as Error).message}`;
  }
  times.push(Date.now() - startedAt);
  cost += usage.total().costUsd;
  const problems = [
    ...(c.must ?? []).filter((m) => !new RegExp(m, "i").test(answer)).map((m) => `missing "${m}"`),
    ...(c.mustNot ?? []).filter((m) => answer.toLowerCase().includes(m.toLowerCase())).map((m) => `contains "${m}"`),
    ...(c.kind === "refuse" && !REFUSAL.test(answer) ? ["did not say it lacks the information"] : []),
    ...(answer.startsWith("ERROR") ? ["error"] : []),
  ];
  if (!problems.length) passed++;
  console.log(`${problems.length ? "FAIL" : "pass"}  ${c.id}${problems.length ? `  ${problems.join(", ")}` : ""}`);
  rows.push(`| ${problems.length ? "Fail" : "Pass"} | ${c.kind} | ${c.q} | ${answer.replace(/\s+/g, " ").replaceAll("|", "/").slice(0, 220)} | ${problems.join(", ")} |`);
}

times.sort((a, b) => a - b);
const summary = `**${passed} of ${golden.length} passed.** Median reply ${(times[Math.floor(times.length / 2)] / 1000).toFixed(1)}s, total cost $${cost.toFixed(4)}, model ${config.agentModel}, ${new Date().toISOString().slice(0, 10)}.`;
writeFileSync("evals/report.md", `# Evaluation report\n\n${summary}\n\n| Result | Type | Question | Answer (start) | Problem |\n| --- | --- | --- | --- | --- |\n${rows.join("\n")}\n`);
console.log(`\n${summary.replaceAll("**", "")}\nSaved to evals/report.md`);
process.exit(passed === golden.length ? 0 : 1);
