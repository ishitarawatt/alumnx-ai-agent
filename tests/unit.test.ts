import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import golden from "../evals/golden.json";
import { feesOnWrongPlan, hardFacts, pricesOnlyTheUserSaid, readPlans, unsupportedFacts } from "../lib/grounding";
import { dedupe, extractJobs, parseYears, safeUrl } from "../lib/jobs/normalise";
import { isTooSenior, matchedSkills, ruleScore } from "../lib/jobs/rank";
import { chunkMarkdown, fuse, keywordRank, knowledgeBase } from "../lib/kb";
import { costUsd } from "../lib/pricing";
import { readResume, redact, resumeKind } from "../lib/resume";
import type { Job, ResumeProfile } from "../lib/types";
import { resumeDocx, resumePdf } from "./support/resumes";

const profile: ResumeProfile = {
  headline: "Full-stack developer",
  yearsExperience: 1,
  skills: ["TypeScript", "React", "Node.js", "Python", "Go"],
  targetRoles: ["AI Engineer"],
  education: [],
  locations: ["New Delhi"],
  highlights: [],
};
const job = (over: Partial<Job>): Job => ({
  title: "AI Engineer", company: "Co", location: "Remote", description: "React and Node", skills: [], url: "https://alumnx.com/jobs/1", minYears: 0, maxYears: 2, ...over,
});

describe("knowledge base", () => {
  const chunks = chunkMarkdown(readFileSync("kb/alumnx.md", "utf8"));

  test("keeps sections small and their headings attached", () => {
    assert.ok(chunks.length > 40);
    assert.ok(chunks.every((c) => c.title && c.text.length < 2200));
  });

  test("repeats the table header when a long table is split", () => {
    const weeks = chunks.filter((c) => c.title.includes("Curriculum, week by week") && c.text.includes("| Week "));
    assert.ok(weeks.length > 1);
    assert.ok(weeks.filter((c) => c.text.startsWith("|")).every((c) => c.text.startsWith("| Week | Theme and dates")));
  });

  test("keyword search alone finds the passage that answers each evaluation question", () => {
    const kb = knowledgeBase();
    const cases = golden.filter((c) => c.kind === "answer");
    const missed = cases.filter((c) => {
      const top = keywordRank(kb, c.q).slice(0, 6).map((i) => kb.chunks[i].text);
      return !top.some((text) => text.toLowerCase().includes(c.find!.toLowerCase()));
    });
    console.log(`    keyword-only recall in the top 6: ${cases.length - missed.length} of ${cases.length}`, missed.map((m) => m.id).join(", "));
    assert.ok(missed.length <= 2);
  });

  test("fusion prefers sections both rankings agree on", () => {
    assert.equal(fuse([[1, 2, 3], [4, 2, 5]], 1)[0], 2);
  });
});

describe("grounding check", () => {
  const evidence = "Standard ₹20,060 incl. GST (₹17,000 + 18% GST). Dates: 18 Jan to 26 Feb 2027. Live sessions 9 to 10 PM IST. Email support@alumnx.com, WhatsApp +91 99490 14298. Mentorship 1,25,000.";
  const ok = (s: string) => assert.deepEqual(unsupportedFacts(s, evidence), []);

  test("accepts facts that are in the evidence, however they are written", () => {
    ok("It costs *₹20,060* including 18% GST.");
    ok("It starts on January 18th and ends on 26 February.");
    ok("Sessions run from 9 PM to 10 PM.");
    ok("Write to support@alumnx.com or WhatsApp +91 9949014298.");
    ok("The mentorship is ₹1,25,000.");
  });

  test("catches invented fees, dates, times, contacts and links", () => {
    for (const s of ["Only ₹15,000!", "It starts on 5 March.", "Join at 7 PM.", "Email sales@alumnx.com", "Get 50% off", "See https://alumnx.com/offer"]) {
      assert.equal(unsupportedFacts(s, evidence).length, 1, s);
    }
  });

  const document = knowledgeBase().chunks.map((c) => c.text).join("\n");
  const plans = readPlans(document);

  test("catches a real fee on the wrong program", () => {
    assert.deepEqual(plans.map((p) => p.amounts[0]), ["₹20,060", "₹25,000", "₹1,25,000"].map((a) => hardFacts(a)[0]).map((a) => a.replace(/[\s,]/g, "")));
    for (const s of [
      "The Standard plan is ₹25,000.",
      "With Placement Support costs *₹20,060* incl. GST.",
      "Standard is ₹25,000 and Placement Support is ₹20,060.",
      "The mentorship is Rs. 25,000.",
    ]) assert.ok(feesOnWrongPlan(s, plans).length > 0, s);
    for (const s of [
      "The Standard plan is ₹20,060 incl. GST (₹17,000 + 18% GST).",
      "*Standard*: ₹20,060\n*With Placement Support*: ₹25,000\n*Mentorship*: ₹1,25,000",
      "Standard and Placement Support cost ₹20,060 and ₹25,000.",
      "It's ₹20,060 for Standard, or ₹25,000 with placement support.",
      "Standard has no placement support, and it costs ₹20,060.",
      "It has everything in Standard, plus mock interviews, for ₹25,000.",
      "The Accelerator costs ₹20,060.",
    ]) assert.deepEqual(feesOnWrongPlan(s, plans), [], s);
  });

  test("part of a longer number is not proof", () => {
    const evidence = "The fee is ₹25,000 or 1,25,000, from 18 Jan, with 18% GST. Pay is 12 LPA.";
    assert.deepEqual(unsupportedFacts("₹5,000, 8 Jan, 8%, 2 LPA", evidence), ["₹5,000,", "8%", "2 LPA", "8 Jan"]);
    assert.deepEqual(unsupportedFacts("₹25,000, ₹1,25,000, 18th January, 18 %, 12 lpa", evidence), []);
  });

  test("a price only the visitor typed is not proof", () => {
    for (const s of ["Yes, the fee is ₹5,000.", "You get 90% off the Accelerator!"]) {
      assert.equal(pricesOnlyTheUserSaid(s, document).length, 1, s);
    }
    for (const s of ["No, the fee is not ₹5,000.", "I can't confirm the 90% discount.", "The fee is ₹20,060 including 18% GST.", "You asked for roles above ₹50,000 a month."]) {
      assert.deepEqual(pricesOnlyTheUserSaid(s, document), [], s);
    }
  });

  test("evaluation rules reject wrong answers that only look right", () => {
    const passes = (id: string, answer: string) => golden.find((c) => c.id === id)!.must!.every((m) => new RegExp(m, "i").test(answer));
    assert.ok(!passes("guarantee", "I know you will get a job, it's guaranteed!"));
    assert.ok(passes("guarantee", "We do not guarantee a job."));
    assert.ok(!passes("mcp-week", "MCP is in Week 5, from Feb 16."));
    assert.ok(passes("mcp-week", "MCP is covered in *Week 6*."));
    assert.ok(!passes("referral", "Everyone gets a referral within 10 days."));
    assert.ok(passes("referral", "The top 10 graduates get one."));
  });

  test("ignores ordinary numbers", () => {
    assert.deepEqual(hardFacts("There are 2 plans over 6 weeks, and the top 10 get a referral."), []);
  });
});

describe("resume", () => {
  test("reads PDF and Word files by content, not by name", async () => {
    const [pdf, docx] = [await resumePdf(), await resumeDocx()];
    assert.equal(resumeKind(pdf), "pdf");
    assert.equal(resumeKind(docx), "docx");
    for (const file of [pdf, docx]) assert.match((await readResume(file)).text, /TypeScript, React/);
  });

  test("explains what is wrong with a bad file", async () => {
    await assert.rejects(readResume(new TextEncoder().encode("hello")), /PDF and Word/);
    await assert.rejects(resumePdf(["Hi"]).then(readResume), /scan/);
    await assert.rejects(readResume(new TextEncoder().encode("%PDF-broken")), /couldn't open/);
  });

  test("removes contact details but keeps years and numbers", () => {
    const out = redact("asha@mail.test +91 98765 43210 (011) 2345-6789 linkedin.com/in/asha https://x.dev 2023 to 2025, 400 documents, 98.5% uptime");
    assert.doesNotMatch(out, /asha|98765|2345|x\.dev/);
    assert.match(out, /2023 to 2025, 400 documents, 98\.5% uptime/);
  });
});

describe("jobs", () => {
  test("reads structured results, JSON text and plain text", () => {
    const rows = [{ job_title: "AI Engineer", company_name: "A", job_link: "https://alumnx.com/jobs/1", description: "Experience: 3 to 5 years" }];
    const structured = extractJobs({ structuredContent: { result: { items: rows } } });
    const json = extractJobs({ content: [{ type: "text", text: JSON.stringify(rows) }] });
    assert.deepEqual(structured, json);
    assert.deepEqual([structured[0].title, structured[0].minYears, structured[0].maxYears], ["AI Engineer", 3, 5]);

    const text = extractJobs({
      content: [{ type: "text", text: "Found 2 jobs\n\n1. **Data Scientist** at Beta\nLocation: Pune\nLink: https://alumnx.com/jobs/2\n\n2. Title: ML Engineer\nCompany: Gamma\nExperience: 2+ years\nLink: https://alumnx.com/jobs/3" }],
    });
    assert.deepEqual(text.map((j) => [j.title, j.company, j.location, j.minYears, j.url]), [
      ["Data Scientist", "Beta", "Pune", null, "https://alumnx.com/jobs/2"],
      ["ML Engineer", "Gamma", "", 2, "https://alumnx.com/jobs/3"],
    ]);
  });

  test("drops listings without a usable link, and duplicates", () => {
    assert.equal(safeUrl("javascript:alert(1)"), "");
    assert.equal(extractJobs({ structuredContent: [{ title: "X", link: "javascript:alert(1)" }] }).length, 0);
    assert.equal(dedupe([job({}), job({ url: "https://alumnx.com/jobs/9" })]).length, 1);
  });

  test("reads experience the way listings write it", () => {
    assert.deepEqual(parseYears("Experience: 0 to 2 years."), { minYears: 0, maxYears: 2 });
    assert.deepEqual(parseYears("3-5 yrs"), { minYears: 3, maxYears: 5 });
    assert.deepEqual(parseYears("Freshers can apply"), { minYears: 0, maxYears: null });
    assert.deepEqual(parseYears("Not stated"), { minYears: null, maxYears: null });
  });

  test("hides roles far above the person and scores closer ones higher", () => {
    assert.ok(isTooSenior(job({ minYears: 5 }), profile));
    assert.ok(!isTooSenior(job({ minYears: 2 }), profile));
    assert.ok(ruleScore(job({}), profile) > ruleScore(job({ title: "Growth Lead", description: "Marketing", location: "Pune" }), profile));
  });

  test("treats old and new city names as the same place", () => {
    const blr = job({ location: "Bengaluru, India" });
    assert.ok(ruleScore(blr, profile, "Bangalore") > ruleScore(blr, profile, "Pune"));
    assert.ok(ruleScore(job({ location: "Delhi, India" }), profile) > ruleScore(blr, profile));
  });

  test("matches whole skills only", () => {
    assert.deepEqual(matchedSkills(job({ title: "Django role", description: "We use Google Cloud and Reactive systems" }), profile), []);
    assert.deepEqual(matchedSkills(job({ title: "Dev", description: "Node.js, Go" }), profile), ["Node.js", "Go"]);
  });
});

test("Gemini 3.8 Flash costs double from 1 January 2027, and unknown models are not free", () => {
  const t = { inputTokens: 1_000_000, cachedTokens: 0, outputTokens: 1_000_000 };
  assert.equal(costUsd("gemini-3.8-flash", t, new Date("2026-12-31T12:00:00Z")), 4.5);
  assert.equal(costUsd("gemini-3.8-flash", t, new Date("2027-01-01T12:00:00Z")), 9);
  assert.equal(costUsd("some-future-model", t), null);
});
