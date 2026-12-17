import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api";
import { logMessage } from "@/lib/services/conversation";
import { logMessageSchema } from "@/lib/validation";

/**
 * POST /api/messages
 * Log one message in or out. The bot calls this for every message it
 * receives from, or sends to, an MR. Conversations start automatically.
 *
 * { phone, direction: "IN"|"OUT", body, type?, actor?, waMessageId?,
 *   timestamp?, profileName?, metadata? }
 */
export const POST = apiRoute(async (req) => {
  const input = logMessageSchema.parse(await req.json());
  const result = await logMessage(input);
  return NextResponse.json(
    {
      duplicate: result.duplicate,
      mrCreated: result.mrCreated,
      conversationStarted: result.conversationStarted,
      mr: result.mr,
      conversation: result.conversation,
      message: result.message,
    },
    { status: result.duplicate ? 200 : 201 },
  );
});
