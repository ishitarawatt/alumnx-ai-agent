import { query } from "@/lib/db";
import { currentUser } from "@/lib/session";
import { getConversation, loadMessages } from "@/lib/store";

type Context = { params: Promise<{ id: string }> };

/** Finds the chat only if it belongs to this browser, so guessing an id shows nothing. */
async function ownConversation(context: Context) {
  const { id } = await context.params;
  const userId = await currentUser();
  if (!userId || !/^[0-9a-f-]{36}$/.test(id)) return null;
  return getConversation(id, userId);
}

export async function GET(_request: Request, context: Context) {
  const conversation = await ownConversation(context);
  if (!conversation) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ id: conversation.id, title: conversation.title, messages: await loadMessages(conversation.id) });
}

export async function DELETE(_request: Request, context: Context) {
  const conversation = await ownConversation(context);
  if (!conversation) return Response.json({ error: "Not found" }, { status: 404 });
  await query("DELETE FROM conversations WHERE id = $1", [conversation.id]);
  return Response.json({ ok: true });
}
