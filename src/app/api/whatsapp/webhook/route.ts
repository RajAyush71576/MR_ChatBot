import { NextResponse, type NextRequest } from "next/server";
import { handleInbound } from "@/lib/bot";
import { updateDeliveryStatus } from "@/lib/services/conversation";
import { checkVerifyToken, parseWebhook, verifySignature } from "@/lib/whatsapp";

/**
 * WhatsApp Cloud API webhook. Configure in Meta App Dashboard →
 * WhatsApp → Configuration: Callback URL = https://<host>/api/whatsapp/webhook,
 * Verify token = WHATSAPP_VERIFY_TOKEN, subscribe to the `messages` field.
 * Not behind API_KEY: Meta authenticates with the verify token (GET) and
 * the X-Hub-Signature-256 HMAC (POST).
 */

// Subscription handshake
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  if (sp.get("hub.mode") === "subscribe" && checkVerifyToken(sp.get("hub.verify_token"))) {
    return new Response(sp.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

// Incoming messages and delivery receipts
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"))) {
    console.warn("[whatsapp] rejected webhook: bad signature");
    return new Response("Invalid signature", { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }

  const { messages, statuses } = parseWebhook(payload);

  try {
    for (const m of messages) await handleInbound(m);
    for (const s of statuses) await updateDeliveryStatus(s.id, s.status, s.errors);
  } catch (err) {
    // Non-200 makes Meta retry; duplicates are ignored via waMessageId.
    console.error("[whatsapp] webhook processing failed", err);
    return NextResponse.json({ error: "processing failed" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
