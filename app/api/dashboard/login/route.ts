import { config } from "@/lib/config";
import { safeEqual, startAdminSession } from "@/lib/session";

/** Slows password guessing. Counted per server instance, which is enough for one shared password. */
const failures: number[] = [];

export async function POST(request: Request) {
  const now = Date.now();
  while (failures.length && failures[0] < now - 60_000) failures.shift();
  if (failures.length >= 10) return Response.json({ error: "Too many tries. Wait a minute." }, { status: 429 });
  if (!config.dashboardPassword) return Response.json({ error: "DASHBOARD_PASSWORD is not set on the server." }, { status: 503 });

  const { password } = (await request.json().catch(() => ({}))) as { password?: unknown };
  if (typeof password !== "string" || !safeEqual(password, config.dashboardPassword)) {
    failures.push(now);
    return Response.json({ error: "That password isn't right." }, { status: 401 });
  }
  await startAdminSession();
  return Response.json({ ok: true });
}
