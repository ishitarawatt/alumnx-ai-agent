import { query } from "./db";
import { totalUsage } from "./llm";
import type { Attachment, ChatMessage, ConversationSummary, JobResults, Rating, ResumeProfile, Source, UsageEvent } from "./types";

export type UserMemory = { facts: string[]; resume: ResumeProfile | null };

export async function getMemory(userId: string): Promise<UserMemory> {
  const [row] = await query<UserMemory>("SELECT facts, resume FROM users WHERE id = $1", [userId]);
  return row ?? { facts: [], resume: null };
}

export async function addFact(userId: string, fact: string) {
  const { facts } = await getMemory(userId);
  const clean = fact.trim().slice(0, 200);
  if (!clean || facts.some((f) => f.toLowerCase() === clean.toLowerCase())) return;
  await query("UPDATE users SET facts = $2 WHERE id = $1", [userId, JSON.stringify([...facts, clean].slice(-12))]);
}

export async function saveResume(userId: string, resume: ResumeProfile | null) {
  await query("UPDATE users SET resume = $2 WHERE id = $1", [userId, resume && JSON.stringify(resume)]);
}

export type Conversation = { id: string; title: string; summary: string; summarisedTo: number };

export async function getConversation(id: string, userId: string): Promise<Conversation | null> {
  const [row] = await query<Conversation>(
    `SELECT id, title, summary, summarised_to::int AS "summarisedTo" FROM conversations WHERE id = $1 AND user_id = $2`,
    [id, userId],
  );
  return row ?? null;
}

export async function createConversation(id: string, userId: string, title: string): Promise<Conversation> {
  await query("INSERT INTO conversations (id, user_id, title) VALUES ($1, $2, $3)", [id, userId, title]);
  return { id, title, summary: "", summarisedTo: 0 };
}

export async function listConversations(userId: string): Promise<ConversationSummary[]> {
  return query<ConversationSummary>(
    `SELECT c.id, c.title, c.updated_at AS "updatedAt", COALESCE(m.content, '') AS preview
       FROM conversations c
       LEFT JOIN LATERAL (
         SELECT left(content, 90) AS content FROM messages WHERE conversation_id = c.id ORDER BY seq DESC LIMIT 1
       ) m ON true
      WHERE c.user_id = $1 ORDER BY c.updated_at DESC LIMIT 100`,
    [userId],
  );
}

type Extra = { attachment?: Attachment; sources?: Source[]; jobResults?: JobResults };

export async function addMessage(conversationId: string, message: { id: string; role: "user" | "assistant"; content: string } & Extra) {
  const { id, role, content, attachment, sources, jobResults } = message;
  await query("INSERT INTO messages (id, conversation_id, role, content, extra) VALUES ($1, $2, $3, $4, $5)", [
    id,
    conversationId,
    role,
    content,
    JSON.stringify({ attachment, sources, jobResults }),
  ]);
  await query("UPDATE conversations SET updated_at = now() WHERE id = $1", [conversationId]);
}

export type HistoryMessage = { seq: number; role: "user" | "assistant"; content: string; extra: Extra };

export async function historyAfter(conversationId: string, seq: number): Promise<HistoryMessage[]> {
  return query<HistoryMessage>(
    "SELECT seq::int AS seq, role, content, extra FROM messages WHERE conversation_id = $1 AND seq > $2 ORDER BY seq",
    [conversationId, seq],
  );
}

export async function saveSummary(conversationId: string, summary: string, upTo: number) {
  await query("UPDATE conversations SET summary = $2, summarised_to = $3 WHERE id = $1", [conversationId, summary, upTo]);
}

export async function loadMessages(conversationId: string): Promise<ChatMessage[]> {
  const rows = await query<{ id: string; role: "user" | "assistant"; content: string; extra: Extra; created_at: string; rating: Rating | null }>(
    `SELECT m.id, m.role, m.content, m.extra, m.created_at, f.rating
       FROM messages m LEFT JOIN feedback f ON f.message_id = m.id
      WHERE m.conversation_id = $1 ORDER BY m.seq`,
    [conversationId],
  );
  const usage = await usageByMessage(conversationId);
  return rows.map((r) => ({
    id: r.id,
    role: r.role,
    content: r.content,
    createdAt: new Date(r.created_at).toISOString(),
    ...r.extra,
    rating: r.rating,
    usage: usage.has(r.id) ? totalUsage(usage.get(r.id)!) : undefined,
  }));
}

export async function usageByMessage(conversationId: string): Promise<Map<string, UsageEvent[]>> {
  const rows = await query<UsageEvent & { messageId: string }>(
    `SELECT message_id AS "messageId", stage, model, input_tokens AS "inputTokens", cached_tokens AS "cachedTokens",
            output_tokens AS "outputTokens", cost_usd AS "costUsd", latency_ms AS "latencyMs"
       FROM usage_events WHERE conversation_id = $1 ORDER BY id`,
    [conversationId],
  );
  const map = new Map<string, UsageEvent[]>();
  for (const { messageId, ...event } of rows) map.set(messageId, [...(map.get(messageId) ?? []), event]);
  return map;
}

/** A rating only counts for a reply in the person's own chat. */
export async function rate(userId: string, messageId: string, rating: Rating | null): Promise<boolean> {
  const [message] = await query<{ conversation_id: string }>(
    `SELECT m.conversation_id FROM messages m JOIN conversations c ON c.id = m.conversation_id
      WHERE m.id = $1 AND m.role = 'assistant' AND c.user_id = $2`,
    [messageId, userId],
  );
  if (!message) return false;
  if (rating === null) await query("DELETE FROM feedback WHERE message_id = $1", [messageId]);
  else
    await query(
      `INSERT INTO feedback (message_id, conversation_id, rating) VALUES ($1, $2, $3)
       ON CONFLICT (message_id) DO UPDATE SET rating = $3, created_at = now()`,
      [messageId, message.conversation_id, rating],
    );
  return true;
}

export async function spentTodayUsd(): Promise<number> {
  const [row] = await query<{ usd: number }>(
    "SELECT COALESCE(sum(cost_usd), 0)::float8 AS usd FROM usage_events WHERE created_at > now() - interval '24 hours'",
  );
  return row.usd;
}

export async function recentMessageCount(userId: string): Promise<number> {
  const [row] = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id
      WHERE c.user_id = $1 AND m.role = 'user' AND m.created_at > now() - interval '10 minutes'`,
    [userId],
  );
  return row.n;
}
