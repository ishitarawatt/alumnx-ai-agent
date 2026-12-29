import { config } from "@/lib/config";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Says which parts are configured, without showing any value. Handy right after a deploy. */
export async function GET() {
  let database = "ok";
  try {
    await query("SELECT 1");
  } catch (error) {
    console.error("Database check failed:", (error as Error).message);
    database = "not reachable";
  }
  const checks = {
    database,
    gemini_key: config.geminiKey ? "set" : "missing",
    jobs_portal_link: config.mcpUrl ? "set" : "missing",
    dashboard_password: config.dashboardPassword ? "set" : "missing",
    session_secret: process.env.SESSION_SECRET ? "set" : "missing",
  };
  const ok = Object.values(checks).every((v) => v === "ok" || v === "set");
  return Response.json({ ok, ...checks }, { status: ok ? 200 : 503 });
}
