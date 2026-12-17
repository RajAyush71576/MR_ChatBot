import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api";
import { endConversation } from "@/lib/services/conversation";
import { endConversationSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string }> };

// POST /api/conversations/:id/end  { reason?, note?, actor? }
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  const { id } = await params;
  const text = await req.text();
  const input = endConversationSchema.parse(text ? JSON.parse(text) : {});
  const conversation = await endConversation(id, input.reason, input.actor, input.note);
  return NextResponse.json(conversation);
});
