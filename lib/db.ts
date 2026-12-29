import { Pool } from "pg";
import { config } from "./config";

/**
 * One tiny query interface over two engines:
 *  - Postgres (DATABASE_URL) in production
 *  - PGlite, Postgres compiled to WASM, when no URL is set, so the project runs with zero setup
 */
type Engine = {
  query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
  exec(sql: string): Promise<unknown>;
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY,
  facts jsonb NOT NULL DEFAULT '[]',
  resume jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS conversations (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL,
  summary text NOT NULL DEFAULT '',
  summarised_to bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS conversations_user ON conversations (user_id, updated_at DESC);
CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY,
  seq bigserial,
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL,
  extra jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_conversation ON messages (conversation_id, seq);
-- Usage outlives a deleted conversation, so the cost totals stay true. It holds no user text.
CREATE TABLE IF NOT EXISTS usage_events (
  id bigserial PRIMARY KEY,
  conversation_id uuid REFERENCES conversations(id) ON DELETE SET NULL,
  message_id uuid,
  stage text NOT NULL,
  model text NOT NULL,
  input_tokens int NOT NULL,
  cached_tokens int NOT NULL,
  output_tokens int NOT NULL,
  cost_usd double precision,
  latency_ms int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS usage_message ON usage_events (message_id);
CREATE INDEX IF NOT EXISTS usage_time ON usage_events (created_at);
-- Human ratings and AI labels are separate tables on purpose: one can never overwrite the other.
CREATE TABLE IF NOT EXISTS feedback (
  message_id uuid PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  rating text NOT NULL CHECK (rating IN ('happy', 'neutral', 'not_happy')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ai_labels (
  message_id uuid PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  question text NOT NULL,
  topic text NOT NULL,
  sentiment text NOT NULL CHECK (sentiment IN ('happy', 'neutral', 'not_happy')),
  reason text NOT NULL DEFAULT '',
  answered boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS settings (
  key text PRIMARY KEY,
  value text NOT NULL
);
CREATE TABLE IF NOT EXISTS kb_vectors (
  hash text NOT NULL,
  model text NOT NULL,
  vector jsonb NOT NULL,
  PRIMARY KEY (hash, model)
);
`;

const store = globalThis as unknown as { __db?: Promise<Engine> };

async function connect(): Promise<Engine> {
  if (config.databaseUrl) {
    const url = new URL(config.databaseUrl);
    const local = ["localhost", "127.0.0.1"].includes(url.hostname);
    // TLS is configured here rather than in the URL, so the certificate is always verified.
    url.searchParams.delete("sslmode");
    const pool = new Pool({
      connectionString: url.toString(),
      max: 5,
      idleTimeoutMillis: 10_000,
      ssl: local ? false : { rejectUnauthorized: true, ca: config.databaseCa },
    });
    // Serverless instances can start together; the lock lets one of them create the tables.
    await pool.query(`BEGIN; SELECT pg_advisory_xact_lock(727274); ${SCHEMA} COMMIT;`);
    return { query: (sql, params) => pool.query(sql, params), exec: (sql) => pool.query(sql) };
  }
  if (process.env.VERCEL) throw new Error("DATABASE_URL is not set");
  const { PGlite } = await import("@electric-sql/pglite");
  const lite = new PGlite(process.env.PGLITE_DIR ?? "./.data");
  await lite.exec(SCHEMA);
  return lite as unknown as Engine;
}

async function engine(): Promise<Engine> {
  store.__db ??= connect().catch((error) => {
    store.__db = undefined;
    throw error;
  });
  return store.__db;
}

export async function query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const db = await engine();
  return (await db.query(sql, params)).rows as T[];
}
