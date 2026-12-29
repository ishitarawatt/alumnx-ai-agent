import { getDashboard } from "@/lib/analytics";
import { isAdmin } from "@/lib/session";

export async function GET(request: Request) {
  if (!(await isAdmin())) return Response.json({ error: "Sign in first" }, { status: 401 });
  const asked = Number(new URL(request.url).searchParams.get("days"));
  return Response.json(await getDashboard([1, 7, 30].includes(asked) ? asked : 7));
}
