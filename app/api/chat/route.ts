import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { labelTurn, summariseOldMessages } from "@/lib/after";
import { replyToResume, runAgent } from "@/lib/agent";
import { config, LIMITS } from "@/lib/config";
import { UsageMeter } from "@/lib/llm";
import { FriendlyError, parseResume, readResume } from "@/lib/resume";
import { requireUser } from "@/lib/session";
import {
  addMessage,
  createConversation,
  getConversation,
  getMemory,
  historyAfter,
  recentMessageCount,
  saveResume,
  spentTodayUsd,
} from "@/lib/store";
import type { Attachment, ChatEvent } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const problem = (text: string, status: number) => Response.json({ error: text }, { status });

/** One endpoint for everything typed or attached in the chat. Streams progress as JSON lines. */
export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > LIMITS.resumeBytes + 50_000) {
    return problem("That file is over 4 MB. Please send a smaller PDF or Word file.", 413);
  }
  const form = await request.formData();
  const text = String(form.get("message") ?? "").trim();
  const file = form.get("file");
  const upload = file instanceof File && file.size > 0 ? file : null;
  if (!text && !upload) return problem("Type a message first.", 400);
  if (text.length > LIMITS.messageChars) return problem(`Please keep messages under ${LIMITS.messageChars} characters.`, 400);

  const userId = await requireUser();
  if ((await recentMessageCount(userId)) >= config.messagesPerTenMinutes) {
    return problem("You're sending messages quickly. Please wait a few minutes and try again.", 429);
  }
  if ((await spentTodayUsd()) >= config.dailyBudgetUsd) {
    return problem("The assistant has reached its daily limit. Please try again tomorrow or write to support@alumnx.com.", 429);
  }

  const requestedId = String(form.get("conversationId") ?? "");
  const title = (text || "Resume and job matches").replace(/\s+/g, " ").slice(0, 60);
  const existing = /^[0-9a-f-]{36}$/.test(requestedId) ? await getConversation(requestedId, userId) : null;
  const conversation = existing ?? (await createConversation(randomUUID(), userId, title));
  const history = await historyAfter(conversation.id, conversation.summarisedTo);

  const usage = new UsageMeter();
  const replyId = randomUUID();
  const encoder = new TextEncoder();
  let finished: () => void;
  const replied = new Promise<void>((resolve) => (finished = resolve));
  let labelThis = false;

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: ChatEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          // The person closed the tab. The reply is still saved for when they come back.
        }
      };
      send({ type: "start", conversationId: conversation.id, title: conversation.title });
      try {
        let attachment: Attachment | undefined;
        if (upload) {
          send({ type: "status", text: "Reading your resume" });
          const resume = await readResume(new Uint8Array(await upload.arrayBuffer()));
          attachment = { name: upload.name.slice(0, 80), kind: resume.kind };
          await addMessage(conversation.id, { id: randomUUID(), role: "user", content: text, attachment });
          await saveResume(userId, await parseResume(resume.text, usage));
        } else {
          await addMessage(conversation.id, { id: randomUUID(), role: "user", content: text });
        }

        const memory = await getMemory(userId);
        const onStatus = (status: string) => send({ type: "status", text: status });
        const reply =
          upload && !text && memory.resume
            ? await replyToResume(memory.resume, usage, onStatus)
            : await runAgent({
                userId,
                memory,
                conversation,
                history,
                message: upload ? `${text}\n[The user just attached a resume. Its profile is saved.]` : text,
                usage,
                onStatus,
              });

        const totals = usage.total();
        const message = { id: replyId, role: "assistant" as const, content: reply.text, sources: reply.sources, jobResults: reply.jobResults };
        await addMessage(conversation.id, message);
        await usage.save(conversation.id, replyId);
        labelThis = true;
        send({ type: "done", message: { ...message, createdAt: new Date().toISOString(), rating: null, usage: totals } });
      } catch (error) {
        const friendly = error instanceof FriendlyError;
        if (!friendly) console.error("Chat failed:", (error as Error).message);
        await usage.save(conversation.id, replyId).catch(() => {});
        send({ type: "error", text: friendly ? error.message : "Something went wrong on my side. Please send that again." });
      } finally {
        finished();
        try {
          controller.close();
        } catch {}
      }
    },
  });

  after(async () => {
    await replied;
    if (!labelThis) return;
    const jobs = [
      labelTurn(conversation.id, replyId, text || "Sent a resume for job matches", usage),
      summariseOldMessages(conversation, usage),
    ];
    for (const result of await Promise.allSettled(jobs)) {
      if (result.status === "rejected") console.warn("Background step failed:", (result.reason as Error).message);
    }
    await usage.save(conversation.id, replyId);
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}
