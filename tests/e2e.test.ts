import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { Dashboard } from "../lib/analytics";
import type { ChatEvent, ChatMessage, ConversationSummary } from "../lib/types";
import { TEST_JOBS } from "./support/fake-portal";
import { resumeDocx, resumePdf } from "./support/resumes";
import { startApp } from "./support/server";

let app: Awaited<ReturnType<typeof startApp>>;

/** A browser: keeps its own cookies. */
class Visitor {
  cookies = new Map<string, string>();
  async fetch(path: string, init: RequestInit = {}) {
    const cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    const response = await fetch(app.url + path, { ...init, headers: { ...init.headers, cookie } });
    for (const c of response.headers.getSetCookie()) {
      const [pair] = c.split(";");
      this.cookies.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
    }
    return response;
  }
  async json<T>(path: string, init?: RequestInit): Promise<T> {
    return (await this.fetch(path, init)).json() as Promise<T>;
  }
  async say(message: string, options: { chat?: string; file?: Uint8Array; name?: string } = {}) {
    const body = new FormData();
    body.set("message", message);
    if (options.chat) body.set("conversationId", options.chat);
    if (options.file) body.set("file", new Blob([Buffer.from(options.file)]), options.name ?? "resume.pdf");
    const response = await this.fetch("/api/chat", { method: "POST", body });
    if (!response.ok) return { status: response.status, error: ((await response.json()) as { error: string }).error, chat: "", statuses: [] as string[] };
    const events = (await response.text()).trim().split("\n").map((l) => JSON.parse(l) as ChatEvent);
    const start = events.find((e) => e.type === "start");
    const done = events.find((e) => e.type === "done");
    const failed = events.find((e) => e.type === "error");
    return {
      status: 200,
      chat: start?.type === "start" ? start.conversationId : "",
      reply: done?.type === "done" ? done.message : undefined,
      error: failed?.type === "error" ? failed.text : undefined,
      statuses: events.flatMap((e) => (e.type === "status" ? [e.text] : [])),
    };
  }
}

const settle = () => new Promise((r) => setTimeout(r, 900)); // the label step runs after the reply

before(async () => {
  app = await startApp(3457);
});
after(() => app.stop());

describe("chat", () => {
  const asha = new Visitor();
  let chat = "";

  test("answers from the knowledge base, with sources and a cost for each step", async () => {
    const { reply, chat: id, statuses } = await asha.say("How much does the FDE Accelerator cost?");
    chat = id;
    assert.match(reply!.content, /₹|fee/i);
    assert.ok(reply!.sources!.length > 0);
    assert.ok(statuses.includes("Checking the Alumnx knowledge base"));
    assert.deepEqual(reply!.usage!.stages.map((s) => s.stage), ["plan", "retrieve", "answer"]);
    assert.ok(reply!.usage!.costUsd > 0);
  });

  test("sends the model its own thought signature back", () => {
    assert.ok(app.gemini.calls.some((c) => c.body.contents?.some((m) => m.role === "model" && JSON.stringify(m.parts).includes("c2lnbmF0dXJl"))));
  });

  test("keeps context within a chat", async () => {
    await asha.say("And how many hours a week is it?", { chat });
    const last = app.gemini.calls.filter((c) => c.body.tools).at(-1)!;
    assert.match(JSON.stringify(last.body.contents), /How much does the FDE Accelerator cost/);
  });

  test("never shows an invented fee, even if the model insists", async () => {
    const { reply } = await asha.say("Can you confirm my discount?", { chat });
    assert.doesNotMatch(reply!.content, /9,999/);
    assert.match(reply!.content, /don't have a confirmed answer/);
  });

  test("remembers people in a later chat", async () => {
    await asha.say("Hi, I am a Java developer with 2 years of experience");
    assert.deepEqual((await asha.json<{ facts: string[] }>("/api/me")).facts, ["Is a Java developer with 2 years of experience"]);
    await asha.say("Which week covers MCP?");
    const last = app.gemini.calls.filter((c) => c.body.tools).at(-1)!;
    assert.match(JSON.stringify(last.body.systemInstruction), /Java developer with 2 years/);
  });

  test("brings back earlier chats, and only to their owner", async () => {
    const chats = await asha.json<ConversationSummary[]>("/api/conversations");
    assert.equal(chats.length, 3);
    const saved = await asha.json<{ messages: ChatMessage[] }>(`/api/conversations/${chat}`);
    assert.equal(saved.messages.length, 6);

    const stranger = new Visitor();
    assert.equal((await stranger.fetch(`/api/conversations/${chat}`)).status, 404);
    await stranger.say("Hello, which week covers MCP?");
    assert.equal((await stranger.fetch(`/api/conversations/${chat}`)).status, 404);
    assert.equal((await stranger.fetch(`/api/conversations/${chat}`, { method: "DELETE" })).status, 404);

    const forged = new Visitor();
    forged.cookies.set("uid", asha.cookies.get("uid")!.replace(/.$/, (c) => (c === "A" ? "B" : "A")));
    assert.equal((await forged.fetch(`/api/conversations/${chat}`)).status, 404);
  });

  test("moves a real fee back to the right program", async () => {
    const { reply } = await asha.say("Please swap the fees");
    assert.match(reply!.content, /Standard plan is ₹20,060/);
    assert.doesNotMatch(reply!.content, /25,000/);
  });

  test("survives a busy model by retrying", async () => {
    app.gemini.failNext(1);
    assert.ok((await new Visitor().say("Where is the office?")).reply);
  });
});

describe("resume and jobs", () => {
  const ravi = new Visitor();

  test("turns a PDF into ranked jobs with the portal's own links", async () => {
    app.portal.calls.length = 0;
    const { reply, statuses } = await ravi.say("", { file: await resumePdf() });
    const results = reply!.jobResults!;
    assert.ok(statuses.includes("Reading your resume"));
    assert.equal(results.found, 5);
    assert.equal(results.tooSenior, 1);
    assert.equal(results.jobs[0].title, "AI Engineer");
    const links = new Set(TEST_JOBS.map((j) => j.link));
    assert.ok(results.jobs.every((j) => links.has(j.url) && j.why));
    assert.ok(!results.jobs.some((j) => /Principal|Growth/.test(j.title)));
    assert.deepEqual(reply!.usage!.stages.map((s) => s.stage), ["resume_parse", "job_rank"]);
  });

  test("combines the portal's resume search with its own keyword searches", () => {
    assert.deepEqual(app.portal.calls.map((c) => c.tool).sort(), ["search_jobs_by_keyword", "search_jobs_by_keyword", "search_jobs_by_resume"]);
  });

  test("never sends contact details to the model or the portal", () => {
    const sent = app.gemini.calls.map((c) => c.raw).join("") + JSON.stringify(app.portal.calls);
    assert.doesNotMatch(sent, /asha\.example@|98765|linkedin\.com\/in\/asha/);
  });

  test("reads Word files, and answers a question sent with the file", async () => {
    const { reply } = await ravi.say("Any jobs in Hyderabad?", { file: await resumeDocx(), name: "resume.docx" });
    assert.ok(reply!.jobResults!.jobs.length > 0);
    assert.match(reply!.content, /closest to your profile/);
  });

  test("uses the saved resume in a new chat", async () => {
    assert.ok((await ravi.say("Show me jobs again")).reply!.jobResults!.jobs.length > 0);
  });

  test("explains unusable files", async () => {
    assert.match((await ravi.say("", { file: new TextEncoder().encode("just text"), name: "a.pdf" })).error!, /PDF and Word/);
    const invoice = await resumePdf(["Invoice number 1042", ...Array(12).fill("Consulting services for the month of November")]);
    assert.match((await ravi.say("", { file: invoice })).error!, /doesn't look like a resume/);
  });

  test("says so when the portal is down, and keeps the resume", async () => {
    app.portal.setDown(true);
    const { reply } = await ravi.say("", { file: await resumePdf() });
    app.portal.setDown(false);
    assert.match(reply!.content, /isn't responding right now/);
  });

  test("never calls post_job and never logs the portal link", () => {
    assert.ok(!app.portal.calls.some((c) => c.tool === "post_job"));
    assert.doesNotMatch(app.logs.join(""), /secret-token-123|test-gemini-key/);
  });

  test("deletes everything on request", async () => {
    await ravi.fetch("/api/me", { method: "DELETE" });
    ravi.cookies.clear();
    assert.deepEqual(await ravi.json("/api/conversations"), []);
  });
});

describe("dashboard", () => {
  const user = new Visitor();
  const admin = new Visitor();

  test("needs the password", async () => {
    assert.equal((await admin.fetch("/api/dashboard")).status, 401);
    assert.equal((await admin.fetch("/api/dashboard/login", { method: "POST", body: JSON.stringify({ password: "wrong" }) })).status, 401);
    assert.equal((await admin.fetch("/api/dashboard/login", { method: "POST", body: JSON.stringify({ password: "test-dashboard" }) })).status, 200);
  });

  test("keeps human ratings and AI labels apart", async () => {
    await settle();
    const before = await admin.json<Dashboard>("/api/dashboard?days=7");
    const { reply, chat } = await user.say("Thanks, great! What do hunt winners get? Mail me at me@mail.test");
    assert.equal((await user.fetch("/api/feedback", { method: "POST", body: JSON.stringify({ messageId: reply!.id, rating: "not_happy" }) })).status, 200);
    await settle();
    const now = await admin.json<Dashboard>("/api/dashboard?days=7");
    assert.equal(now.human.not_happy, before.human.not_happy + 1);
    assert.equal(now.ai.happy, before.ai.happy + 1);
    assert.deepEqual(now.agreement, { both: before.agreement.both + 1, same: before.agreement.same });

    const row = now.conversations.find((c) => c.id === chat)!;
    assert.deepEqual([row.human, row.ai], ["not_happy", "happy"]);
    assert.ok(!JSON.stringify(now).includes("me@mail.test"));
  });

  test("shows topics, cost by step, and what the agent could not answer", async () => {
    const d = await admin.json<Dashboard>("/api/dashboard?days=7");
    assert.ok(d.topics.some((t) => t.topic === "programs_and_fees"));
    assert.ok(d.stages.some((s) => s.stage === "label"));
    assert.ok(d.gaps.some((g) => /discount/.test(g.question)));
    assert.equal(d.daily.length, 7);
    const total = d.stages.reduce((n, s) => n + s.costUsd, 0);
    assert.ok(Math.abs(total - d.totals.costUsd) < 1e-9);
  });

  test("a stranger cannot rate someone else's reply", async () => {
    const { reply } = await user.say("Where is the office?");
    const stranger = new Visitor();
    await stranger.say("Which week covers MCP?");
    assert.equal((await stranger.fetch("/api/feedback", { method: "POST", body: JSON.stringify({ messageId: reply!.id, rating: "happy" }) })).status, 404);
  });
});

test("long chats are summarised, and fast senders are slowed down", async () => {
  const v = new Visitor();
  let chat = "";
  for (let i = 0; i < 20; i++) {
    const turn = await v.say(`Question ${i}: what happens in week ${(i % 6) + 1}?`, { chat });
    chat = turn.chat;
  }
  assert.equal((await v.say("One more", { chat })).status, 429);
  const withTools = app.gemini.calls.filter((c) => c.body.tools).at(-1)!;
  assert.match(JSON.stringify(withTools.body.systemInstruction), /The user asked about fees and dates/);
  assert.ok(withTools.body.contents.length < 30);
});
