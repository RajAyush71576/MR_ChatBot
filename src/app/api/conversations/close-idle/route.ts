import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api";
import { closeIdleConversations } from "@/lib/services/conversation";

// POST /api/conversations/close-idle  (call from a cron job, e.g. every 15 min)
export const POST = apiRoute(async () => {
  const closed = await closeIdleConversations();
  return NextResponse.json({ closed });
});
