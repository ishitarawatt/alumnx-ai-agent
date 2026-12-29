import { z } from "zod";
import { currentUser } from "@/lib/session";
import { rate } from "@/lib/store";

const body = z.object({ messageId: z.uuid(), rating: z.enum(["happy", "neutral", "not_happy"]).nullable() });

export async function POST(request: Request) {
  const userId = await currentUser();
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!userId || !parsed.success) return Response.json({ error: "Invalid feedback" }, { status: 400 });
  const saved = await rate(userId, parsed.data.messageId, parsed.data.rating);
  return Response.json({ ok: saved }, { status: saved ? 200 : 404 });
}
