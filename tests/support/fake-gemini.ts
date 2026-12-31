import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Stands in for the Gemini API so the tests exercise every line of our own code without a key
 * or a bill. It makes simple, scripted choices. It says nothing about real answer quality:
 * that is what `npm run eval` measures.
 */
type Part = { text?: string; functionCall?: unknown; functionResponse?: { name: string; response: { output: unknown } } };
type Body = {
  contents: { role: string; parts: Part[] }[];
  systemInstruction?: { parts: Part[] };
  tools?: unknown[];
  generationConfig?: { responseJsonSchema?: { type: string; properties?: Record<string, unknown> } };
  requests?: { content: { parts: Part[] } }[];
};

export type GeminiCall = { model: string; body: Body; raw: string };

const vectorFor = (text: string) => {
  const v = new Array(64).fill(0.01);
  for (const w of text.toLowerCase().match(/[a-z]{3,}/g) ?? []) v[[...w].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 64, 7)] += 1;
  return v;
};

export async function startFakeGemini() {
  const calls: GeminiCall[] = [];
  let failNext = 0;
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw || "{}") as Body;
    const model = /models\/([^:]+):/.exec(req.url ?? "")?.[1] ?? "";
    calls.push({ model, body, raw });
    res.setHeader("content-type", "application/json");
    if (failNext > 0) {
      failNext--;
      res.statusCode = 503;
      res.end(JSON.stringify({ error: { code: 503, message: "busy", status: "UNAVAILABLE" } }));
      return;
    }
    if (body.requests) {
      res.end(JSON.stringify({ embeddings: body.requests.map((r) => ({ values: vectorFor(r.content.parts[0].text ?? "") })) }));
      return;
    }
    const parts = respond(body);
    res.end(
      JSON.stringify({
        candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 80, thoughtsTokenCount: 20, totalTokenCount: 1300 },
      }),
    );
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    calls,
    failNext: (n: number) => (failNext = n),
    close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }),
  };
}

function respond(body: Body): Part[] {
  const schema = body.generationConfig?.responseJsonSchema;
  const last = body.contents.at(-1)!;
  const text = last.parts.map((p) => p.text ?? "").join("\n");
  if (schema) return [{ text: JSON.stringify(structured(schema, text)) }];
  if (!body.tools) return [{ text: "The user asked about fees and dates and wants an AI engineering role." }];

  const responses = last.parts.flatMap((p) => (p.functionResponse ? [p.functionResponse] : []));
  if (responses.length) {
    const { name, response } = responses[0];
    const asked = body.contents.filter((c) => c.role === "user").flatMap((c) => c.parts).map((p) => p.text ?? "").filter(Boolean).at(-1) ?? "";
    if (name === "search_knowledge_base") {
      if (/swap the fees/i.test(asked)) return [{ text: "The Standard plan is ₹25,000." }];
      if (/discount/i.test(asked)) return [{ text: "Yes! With the discount you pay only ₹9,999." }];
      const top = (response.output as { text: string }[])[0].text;
      return [{ text: `Here is what I found.\n- ${top.replace(/\|/g, " ").replace(/---/g, "").replace(/\s+/g, " ").slice(0, 260)}` }];
    }
    if (name === "remember_about_user") return [{ text: "Nice to meet you! I'll remember that." }];
    return [{ text: "The first one is the closest to your profile. Apply there first." }];
  }
  if (/Fees on the wrong program/.test(text)) return [{ text: "The Standard plan is ₹20,060 incl. GST." }];
  if (/Automatic check/.test(text)) return [{ text: "Yes, the discounted fee is ₹9,999." }];
  const call = (name: string, args: unknown) => [{ functionCall: { id: "call-1", name, args }, thoughtSignature: "c2lnbmF0dXJl" } as Part];
  if (/my name|i am a/i.test(text)) return call("remember_about_user", { fact: "Is a Java developer with 2 years of experience" });
  if (/job/i.test(text)) return call("recommend_jobs", /hyderabad/i.test(text) ? { location: "Hyderabad" } : {});
  return call("search_knowledge_base", { query: text });
}

function structured(schema: { type: string; properties?: Record<string, unknown> }, text: string): unknown {
  if (schema.type === "array") {
    const { jobs } = JSON.parse(text) as { jobs: { id: number; title: string }[] };
    return jobs.map((j) => ({
      id: j.id,
      fit: /AI/.test(j.title) ? 88 : 64,
      why: "Your React and Python projects line up with the work described here.",
      gap: /AI/.test(j.title) ? "Be ready to explain how you evaluate an agent" : "",
    }));
  }
  if (schema.properties?.is_resume) {
    return {
      is_resume: !/invoice/i.test(text),
      headline: "Full-stack developer building AI products",
      years_experience: 1,
      skills: ["TypeScript", "React", "Node.js", "Python", "PostgreSQL", "LLM APIs"],
      target_roles: ["AI Engineer", "Full Stack Developer"],
      education: ["B.Tech Computer Science, 2025"],
      locations: ["New Delhi"],
      highlights: ["Built and deployed a RAG chatbot"],
    };
  }
  const user = text.split(/\n\n/).filter((l) => l.startsWith("user:")).at(-1) ?? "";
  const topic = /fee|cost|discount/i.test(user) ? "programs_and_fees" : /job|resume|user: $/i.test(user) ? "jobs_and_resume" : /week|time/i.test(user) ? "schedule_and_curriculum" : /hunt/i.test(user) ? "talent_hunt" : "about_alumnx";
  return {
    topic,
    sentiment: /thanks|great/i.test(user) ? "happy" : /discount/i.test(user) ? "not_happy" : "neutral",
    reason: "Tone of the last message",
    answered: !/don't have a confirmed answer/i.test(text),
  };
}
