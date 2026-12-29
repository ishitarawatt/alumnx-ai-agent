import { query } from "@/lib/db";
import { currentUser, forgetUserCookie } from "@/lib/session";
import { getMemory, saveResume } from "@/lib/store";

/** What the assistant remembers about this browser's user. */
export async function GET() {
  const userId = await currentUser();
  return Response.json(userId ? await getMemory(userId) : { facts: [], resume: null });
}

/** ?only=resume removes the resume profile. Without it, everything about the user is deleted. */
export async function DELETE(request: Request) {
  const userId = await currentUser();
  if (!userId) return Response.json({ ok: true });
  if (new URL(request.url).searchParams.get("only") === "resume") {
    await saveResume(userId, null);
  } else {
    await query("DELETE FROM users WHERE id = $1", [userId]);
    await forgetUserCookie();
  }
  return Response.json({ ok: true });
}
