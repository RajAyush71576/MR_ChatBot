"use server";

import crypto from "node:crypto";
import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { z } from "zod";
import { handleInbound } from "@/lib/bot";
import { END_REASONS } from "@/lib/constants";
import { endConversation, logMessage } from "@/lib/services/conversation";
import { ConflictError, createMR, updateMR } from "@/lib/services/mr";
import { logMessageSchema, mrCreateSchema } from "@/lib/validation";
import { sendAndLog } from "@/lib/whatsapp";

export type FormState = { error?: string; fieldErrors?: Record<string, string[]>; ok?: boolean };

function mrFields(fd: FormData) {
  const get = (k: string) => (fd.get(k) as string | null) ?? "";
  return {
    phone: get("phone"),
    name: get("name"),
    company: get("company"),
    companyAddress: get("companyAddress"),
    email: get("email"),
    territory: get("territory"),
    designation: get("designation"),
    employeeId: get("employeeId"),
    division: get("division"),
    altContactPhone: get("altContactPhone"),
    altContactEmail: get("altContactEmail"),
    notes: get("notes"),
  };
}

export async function createMRAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const parsed = mrCreateSchema.safeParse(mrFields(fd));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  let id: string;
  try {
    id = (await createMR(parsed.data)).id;
  } catch (e) {
    if (e instanceof ConflictError) return { fieldErrors: { phone: [e.message] } };
    throw e;
  }
  redirect(`/mrs/${id}`);
}

export async function updateMRAction(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const parsed = mrCreateSchema.safeParse(mrFields(fd));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  try {
    await updateMR(id, parsed.data);
  } catch (e) {
    if (e instanceof ConflictError) return { fieldErrors: { phone: [e.message] } };
    throw e;
  }
  refresh();
  return { ok: true };
}

export async function setMRActiveAction(id: string, isActive: boolean) {
  await updateMR(id, { isActive });
  refresh();
}

export async function endConversationAction(id: string, fd: FormData) {
  const reason = z.enum(END_REASONS).catch("MANUAL").parse(fd.get("reason"));
  const note = (fd.get("note") as string | null)?.trim() || null;
  await endConversation(id, reason, "ADMIN", note);
  refresh();
}

/** Test helper: log a message as if it came through WhatsApp. IN messages run the real bot logic. */
export async function simulateMessageAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const parsed = logMessageSchema.safeParse({
    phone: fd.get("phone"),
    direction: fd.get("direction"),
    body: fd.get("body"),
    metadata: { simulated: true },
  });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  if (!parsed.data.body.trim()) return { fieldErrors: { body: ["Message is empty"] } };

  if (parsed.data.direction === "IN") {
    await handleInbound({
      from: parsed.data.phone,
      id: `sim-${crypto.randomUUID()}`,
      timestamp: new Date(),
      type: "TEXT",
      body: parsed.data.body,
      raw: { simulated: true },
    });
  } else {
    await logMessage(parsed.data);
  }
  refresh();
  return { ok: true };
}

/** Send a real WhatsApp message from the dashboard (logged as ADMIN). */
export async function sendWhatsAppAction(phone: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const body = ((fd.get("body") as string | null) ?? "").trim();
  if (!body) return { error: "Message is empty" };
  const result = await sendAndLog(phone, body, "ADMIN");
  refresh();
  return result.ok ? { ok: true } : { error: result.error };
}
