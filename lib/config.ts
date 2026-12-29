/** All environment access lives here. Nothing secret is ever sent to the browser. */
export const config = {
  get geminiKey() {
    return process.env.GEMINI_API_KEY ?? "";
  },
  /** Only set in tests, to point the SDK at a stand-in server. */
  get geminiBaseUrl() {
    return process.env.GEMINI_BASE_URL;
  },
  /** Plans, calls tools and writes the answers. */
  get agentModel() {
    return process.env.GEMINI_AGENT_MODEL ?? "gemini-3.8-flash";
  },
  /** Cheap, high-volume work: resume parsing, turn labelling, summaries. */
  get fastModel() {
    return process.env.GEMINI_FAST_MODEL ?? "gemini-3.5-flash-lite";
  },
  get embedModel() {
    return process.env.GEMINI_EMBED_MODEL ?? "gemini-embedding-2";
  },
  /** Personal link from alumnx.com/jobs. It works like a password, so it is never logged. */
  get mcpUrl() {
    return process.env.ALUMNX_MCP_URL ?? "";
  },
  get databaseUrl() {
    return process.env.DATABASE_URL ?? process.env.POSTGRES_URL ?? "";
  },
  get databaseCa() {
    return process.env.DATABASE_CA_CERT;
  },
  /** Optional. Without it, a random secret is created once and kept in the database. */
  get sessionSecret() {
    return process.env.SESSION_SECRET ?? "";
  },
  get dashboardPassword() {
    return process.env.DASHBOARD_PASSWORD ?? "";
  },
  /** Hard stop on model spend per day, across all users. */
  get dailyBudgetUsd() {
    return Number(process.env.DAILY_BUDGET_USD ?? 3);
  },
  get messagesPerTenMinutes() {
    return Number(process.env.MESSAGES_PER_10_MIN ?? 20);
  },
};

export const LIMITS = {
  messageChars: 2000,
  resumeBytes: 4 * 1024 * 1024,
  resumeChars: 20_000,
  toolRounds: 4,
  historyMessages: 10,
  /** Older messages are folded into a running summary once this many are waiting. */
  summariseAfter: 8,
  jobsShown: 5,
};
