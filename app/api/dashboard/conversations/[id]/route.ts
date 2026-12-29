import { query } from "@/lib/db";
import { redact } from "@/lib/resume";
import { isAdmin } from "@/lib/session";
import { loadMessages } from "@/lib/store";
import type { Rating } from "@/lib/types";

/** One conversation for the dashboard: messages, cost per query, and both sentiment sources. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return Response.json({ error: "Sign in first" }, { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ error: "Not found" }, { status: 404 });
  const labels = await query<{ messageId: string; sentiment: Rating; reason: string; topic: string; answered: boolean }>(
    `SELECT message_id AS "messageId", sentiment, reason, topic, answered FROM ai_labels WHERE conversation_id = $1`,
    [id],
  );
  const messages = (await loadMessages(id)).map((m) => ({
    ...m,
    content: redact(m.content),
    attachment: m.attachment && { ...m.attachment, name: `resume.${m.attachment.kind}` },
    label: labels.find((l) => l.messageId === m.id) ?? null,
  }));
  return Response.json({ messages });
}
