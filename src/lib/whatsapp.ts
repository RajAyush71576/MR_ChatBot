import crypto from "node:crypto";
import type { Actor } from "./constants";
import { logMessage } from "./services/conversation";

/** WhatsApp Cloud API client (Meta Graph API). */

const cfg = () => ({
  token: process.env.WHATSAPP_ACCESS_TOKEN ?? "",
  phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID ?? "",
  appSecret: process.env.WHATSAPP_APP_SECRET ?? "",
  verifyToken: process.env.WHATSAPP_VERIFY_TOKEN ?? "",
  version: process.env.WHATSAPP_API_VERSION || "v23.0",
});

export const isWhatsAppConfigured = () => {
  const c = cfg();
  return Boolean(c.token && c.phoneNumberId);
};

export const checkVerifyToken = (token: string | null) => {
  const expected = cfg().verifyToken;
  return Boolean(expected) && token === expected;
};

/**
 * Validate the X-Hub-Signature-256 header Meta sends with every webhook.
 * If WHATSAPP_APP_SECRET is not set the check is skipped (dev only).
 */
export function verifySignature(rawBody: string, header: string | null): boolean {
  const secret = cfg().appSecret;
  if (!secret) return true;
  if (!header?.startsWith("sha256=")) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const given = header.slice(7);
  return (
    given.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(given, "hex"), Buffer.from(expected, "hex"))
  );
}

export class WhatsAppError extends Error {
  constructor(message: string, readonly details?: unknown) {
    super(message);
  }
}

async function graphPost(path: string, body: unknown) {
  const c = cfg();
  if (!c.token || !c.phoneNumberId) throw new WhatsAppError("WhatsApp is not configured");
  const res = await fetch(`https://graph.facebook.com/${c.version}/${c.phoneNumberId}/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${c.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json?.error?.message ?? `Graph API error ${res.status}`;
    throw new WhatsAppError(msg, json?.error);
  }
  return json;
}

/** Download a WhatsApp media attachment (e.g. a visiting-card photo): resolve its URL, then fetch the bytes. */
export async function downloadMedia(mediaId: string): Promise<Buffer> {
  const c = cfg();
  if (!c.token) throw new WhatsAppError("WhatsApp is not configured");
  const meta = await fetch(`https://graph.facebook.com/${c.version}/${mediaId}`, {
    headers: { Authorization: `Bearer ${c.token}` },
    cache: "no-store",
  });
  const metaJson = await meta.json().catch(() => ({}));
  if (!meta.ok || !metaJson?.url) throw new WhatsAppError(metaJson?.error?.message ?? "Could not resolve media URL", metaJson?.error);
  const file = await fetch(metaJson.url, { headers: { Authorization: `Bearer ${c.token}` }, cache: "no-store" });
  if (!file.ok) throw new WhatsAppError(`Media download failed (${file.status})`);
  return Buffer.from(await file.arrayBuffer());
}

export interface Button {
  id: string;
  title: string;
}
export interface ListRow {
  id: string;
  title: string;
  description?: string;
}

/** What the bot sends: plain text, text + up to 3 reply buttons, or text + a pick list (max 10 rows). */
export type OutContent =
  | string
  | { text: string; buttons: Button[] }
  | { text: string; list: { button: string; rows: ListRow[] } };

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

function toPayload(content: OutContent) {
  if (typeof content === "string") {
    return { type: "text", text: { preview_url: false, body: cut(content, 4096) } };
  }
  if ("buttons" in content) {
    return {
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: cut(content.text, 1024) },
        action: {
          buttons: content.buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id, title: cut(b.title, 20) } })),
        },
      },
    };
  }
  return {
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: cut(content.text, 1024) },
      action: {
        button: cut(content.list.button, 20),
        sections: [
          {
            title: cut(content.list.button, 24),
            rows: content.list.rows.slice(0, 10).map((r) => ({
              id: r.id,
              title: cut(r.title, 24),
              ...(r.description ? { description: cut(r.description, 72) } : {}),
            })),
          },
        ],
      },
    },
  };
}

/** How a sent message reads in the transcript. */
export function renderContent(content: OutContent) {
  if (typeof content === "string") return content;
  if ("buttons" in content) return `${content.text}\n\n${content.buttons.map((b) => `[${b.title}]`).join(" ")}`;
  const rows = content.list.rows.map((r, i) => `${i + 1}. ${r.title}${r.description ? ` (${r.description})` : ""}`);
  return `${content.text}\n\n${rows.join("\n")}`;
}

/** Send a message. Returns the wamid of the sent message. */
export async function sendContent(to: string, content: OutContent): Promise<string> {
  const json = await graphPost("messages", {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    ...toPayload(content),
  });
  return json.messages?.[0]?.id;
}

export const sendText = (to: string, text: string) => sendContent(to, text);

/**
 * Send an approved WhatsApp message template — required to reach someone
 * outside the 24h session window (e.g. a reminder that lands hours after
 * their last message). Looks up the template name from
 * `WHATSAPP_TEMPLATE_<event>`; if unset, falls back to a plain text send,
 * which only works inside an active session. No template is pre-registered
 * with Meta by this code — set the env var once you've had one approved.
 */
export async function sendTemplate(to: string, event: string, bodyParams: string[], fallbackText: string): Promise<string> {
  const templateName = process.env[`WHATSAPP_TEMPLATE_${event}`];
  if (!templateName) return sendText(to, fallbackText);
  const json = await graphPost("messages", {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "template",
    template: {
      name: templateName,
      language: { code: process.env.WHATSAPP_TEMPLATE_LOCALE || "en" },
      components: bodyParams.length ? [{ type: "body", parameters: bodyParams.map((text) => ({ type: "text", text })) }] : undefined,
    },
  });
  return json.messages?.[0]?.id;
}

/** Send without throwing; the result says whether it went out. */
export async function trySend(to: string, content: OutContent) {
  try {
    return { ok: true as const, waMessageId: await sendContent(to, content) };
  } catch (e) {
    const err = e as WhatsAppError;
    console.warn(`[whatsapp] send to ${to} failed:`, err.message);
    return { ok: false as const, error: err.message, details: err.details };
  }
}

/** Mark an inbound message as read (blue ticks). Best effort. */
export async function markRead(waMessageId: string) {
  try {
    await graphPost("messages", {
      messaging_product: "whatsapp",
      status: "read",
      message_id: waMessageId,
    });
  } catch (e) {
    console.warn("markRead failed:", (e as Error).message);
  }
}

/**
 * Send a message to an MR over WhatsApp and log it. If sending fails the
 * attempt is still logged (deliveryStatus FAILED) so the transcript shows it.
 */
export async function sendAndLog(phone: string, content: OutContent, actor: Actor = "BOT") {
  const body = renderContent(content);
  const type = typeof content === "string" ? "TEXT" : "INTERACTIVE";
  const options = typeof content === "string" ? undefined : content;
  const sent = await trySend(phone, content);
  if (sent.ok) {
    const result = await logMessage({ phone, direction: "OUT", actor, type, body, waMessageId: sent.waMessageId, metadata: options });
    return { ok: true as const, ...result };
  }
  const result = await logMessage({
    phone,
    direction: "OUT",
    actor,
    type,
    body,
    deliveryStatus: "FAILED",
    metadata: { error: sent.error, details: sent.details, options },
  });
  return { ok: false as const, error: sent.error, ...result };
}

// ---------- webhook payload parsing ----------

export interface InboundMessage {
  from: string;
  id: string;
  timestamp: Date;
  type: "TEXT" | "INTERACTIVE" | "IMAGE" | "DOCUMENT" | "LOCATION" | "OTHER";
  body: string;
  /** id of the tapped reply button / list row */
  replyId?: string;
  /** Graph API media id, for IMAGE/DOCUMENT — fetch bytes with downloadMedia() */
  mediaId?: string;
  profileName?: string;
  raw: unknown;
}

export interface StatusUpdate {
  id: string;
  status: string;
  timestamp: Date;
  recipient: string;
  errors?: unknown;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function describe(m: any): Pick<InboundMessage, "type" | "body" | "replyId" | "mediaId"> {
  switch (m.type) {
    case "text":
      return { type: "TEXT", body: m.text?.body ?? "" };
    case "interactive": {
      const r = m.interactive?.button_reply ?? m.interactive?.list_reply;
      return { type: "INTERACTIVE", body: r?.title ?? "[interactive]", replyId: r?.id };
    }
    case "button":
      return { type: "INTERACTIVE", body: m.button?.text ?? "[button]", replyId: m.button?.payload };
    case "image":
      return { type: "IMAGE", body: m.image?.caption || "[image]", mediaId: m.image?.id };
    case "document":
      return { type: "DOCUMENT", body: m.document?.caption || `[document] ${m.document?.filename ?? ""}`.trim() };
    case "location": {
      const l = m.location ?? {};
      return { type: "LOCATION", body: `[location] ${l.name ?? ""} ${l.latitude},${l.longitude}`.trim() };
    }
    default:
      return { type: "OTHER", body: `[${m.type}]` };
  }
}

export function parseWebhook(payload: any): { messages: InboundMessage[]; statuses: StatusUpdate[] } {
  const messages: InboundMessage[] = [];
  const statuses: StatusUpdate[] = [];
  for (const entry of payload?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      if (change?.field !== "messages") continue;
      const value = change.value ?? {};
      const names = new Map<string, string>(
        (value.contacts ?? []).map((c: any) => [c.wa_id, c.profile?.name]),
      );
      for (const m of value.messages ?? []) {
        messages.push({
          from: m.from,
          id: m.id,
          timestamp: new Date(Number(m.timestamp) * 1000),
          profileName: names.get(m.from),
          raw: m,
          ...describe(m),
        });
      }
      for (const s of value.statuses ?? []) {
        statuses.push({
          id: s.id,
          status: String(s.status).toUpperCase(),
          timestamp: new Date(Number(s.timestamp) * 1000),
          recipient: s.recipient_id,
          errors: s.errors,
        });
      }
    }
  }
  return { messages, statuses };
}
/* eslint-enable @typescript-eslint/no-explicit-any */
