import { currentUser } from "@/lib/session";
import { listConversations } from "@/lib/store";

export async function GET() {
  const userId = await currentUser();
  return Response.json(userId ? await listConversations(userId) : []);
}
