import { query } from "./db";
import { redact } from "./resume";
import type { Rating, Stage, Topic } from "./types";

export type RatingCounts = Record<Rating, number>;
export type ConversationRow = {
  id: string;
  title: string;
  updatedAt: string;
  questions: number;
  tokens: number;
  costUsd: number;
  human: Rating | null;
  ai: Rating | null;
};
export type Dashboard = {
  days: number;
  totals: { conversations: number; questions: number; people: number; inputTokens: number; outputTokens: number; costUsd: number; unanswered: number };
  topics: { topic: Topic; count: number }[];
  human: RatingCounts;
  ai: RatingCounts;
  /** Replies that have both a human rating and an AI label, and how often the two agree. */
  agreement: { both: number; same: number };
  stages: { stage: Stage; calls: number; inputTokens: number; outputTokens: number; costUsd: number; avgMs: number }[];
  daily: { day: string; costUsd: number; tokens: number }[];
  gaps: { question: string; topic: Topic; at: string }[];
  conversations: ConversationRow[];
};

const RECENT = "created_at > now() - make_interval(days => $1::int)";

async function countRatings(sql: string, days: number): Promise<RatingCounts> {
  const counts: RatingCounts = { happy: 0, neutral: 0, not_happy: 0 };
  for (const r of await query<{ rating: Rating; n: number }>(sql, [days])) counts[r.rating] = r.n;
  return counts;
}

export async function getDashboard(days: number): Promise<Dashboard> {
  const [totals] = await query<Dashboard["totals"]>(
    `SELECT
       (SELECT count(DISTINCT conversation_id)::int FROM messages WHERE ${RECENT}) AS conversations,
       (SELECT count(*)::int FROM messages WHERE role = 'user' AND ${RECENT}) AS questions,
       (SELECT count(DISTINCT c.user_id)::int FROM messages m JOIN conversations c ON c.id = m.conversation_id
         WHERE m.${RECENT}) AS people,
       (SELECT COALESCE(sum(input_tokens), 0)::int FROM usage_events WHERE ${RECENT}) AS "inputTokens",
       (SELECT COALESCE(sum(output_tokens), 0)::int FROM usage_events WHERE ${RECENT}) AS "outputTokens",
       (SELECT COALESCE(sum(cost_usd), 0)::float8 FROM usage_events WHERE ${RECENT}) AS "costUsd",
       (SELECT count(*)::int FROM ai_labels WHERE NOT answered AND topic <> 'off_topic' AND ${RECENT}) AS unanswered`,
    [days],
  );
  const topics = await query<{ topic: Topic; count: number }>(
    `SELECT topic, count(*)::int AS count FROM ai_labels WHERE ${RECENT} GROUP BY topic ORDER BY count DESC`,
    [days],
  );
  const human = await countRatings(`SELECT rating, count(*)::int AS n FROM feedback WHERE ${RECENT} GROUP BY rating`, days);
  const ai = await countRatings(`SELECT sentiment AS rating, count(*)::int AS n FROM ai_labels WHERE ${RECENT} GROUP BY sentiment`, days);
  const [agreement] = await query<Dashboard["agreement"]>(
    `SELECT count(*)::int AS both, count(*) FILTER (WHERE f.rating = l.sentiment)::int AS same
       FROM feedback f JOIN ai_labels l USING (message_id) WHERE f.${RECENT}`,
    [days],
  );
  const stages = await query<Dashboard["stages"][number]>(
    `SELECT stage, count(*)::int AS calls, sum(input_tokens)::int AS "inputTokens", sum(output_tokens)::int AS "outputTokens",
            COALESCE(sum(cost_usd), 0)::float8 AS "costUsd", avg(latency_ms)::int AS "avgMs"
       FROM usage_events WHERE ${RECENT} GROUP BY stage ORDER BY "costUsd" DESC`,
    [days],
  );
  const daily = await query<Dashboard["daily"][number]>(
    `SELECT to_char(d, 'YYYY-MM-DD') AS day, COALESCE(sum(u.cost_usd), 0)::float8 AS "costUsd",
            COALESCE(sum(u.input_tokens + u.output_tokens), 0)::int AS tokens
       FROM generate_series(
              (now() AT TIME ZONE 'Asia/Kolkata')::date - ($1::int - 1), (now() AT TIME ZONE 'Asia/Kolkata')::date, interval '1 day') d
       LEFT JOIN usage_events u ON (u.created_at AT TIME ZONE 'Asia/Kolkata')::date = d::date
      GROUP BY d ORDER BY d`,
    [days],
  );
  const gaps = await query<Dashboard["gaps"][number]>(
    `SELECT question, topic, created_at AS at FROM ai_labels
      WHERE NOT answered AND topic <> 'off_topic' AND ${RECENT} ORDER BY created_at DESC LIMIT 12`,
    [days],
  );
  const conversations = await query<ConversationRow>(
    `SELECT c.id, c.title, c.updated_at AS "updatedAt",
            (SELECT count(*)::int FROM messages WHERE conversation_id = c.id AND role = 'user') AS questions,
            (SELECT COALESCE(sum(input_tokens + output_tokens), 0)::int FROM usage_events WHERE conversation_id = c.id) AS tokens,
            (SELECT COALESCE(sum(cost_usd), 0)::float8 FROM usage_events WHERE conversation_id = c.id) AS "costUsd",
            (SELECT rating FROM feedback WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) AS human,
            (SELECT sentiment FROM ai_labels WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) AS ai
       FROM conversations c WHERE c.updated_at > now() - make_interval(days => $1::int)
      ORDER BY c.updated_at DESC LIMIT 50`,
    [days],
  );
  // Visitors may type contact details, so text is masked before staff see it.
  return {
    days,
    totals,
    topics,
    human,
    ai,
    agreement,
    stages,
    daily,
    gaps: gaps.map((g) => ({ ...g, question: redact(g.question) })),
    conversations: conversations.map((c) => ({ ...c, title: redact(c.title) })),
  };
}
