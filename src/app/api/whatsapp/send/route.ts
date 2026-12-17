import { NextResponse } from "next/server";
import { z } from "zod";
import { apiRoute } from "@/lib/api";
import { ACTORS } from "@/lib/constants";
import { phoneSchema } from "@/lib/validation";
import { sendAndLog } from "@/lib/whatsapp";

const schema = z.object({
  phone: phoneSchema,
  body: z.string().trim().min(1).max(4096),
  actor: z.enum(ACTORS).default("BOT"),
});

// POST /api/whatsapp/send  { phone, body, actor? } — send a text and log it
export const POST = apiRoute(async (req) => {
  const { phone, body, actor } = schema.parse(await req.json());
  const result = await sendAndLog(phone, body, actor);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 502 });
  return NextResponse.json({ message: result.message, conversation: result.conversation }, { status: 201 });
});
