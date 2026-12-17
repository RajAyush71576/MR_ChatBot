import type { Doctor, Staff } from "@prisma/client";
import { prisma } from "./db";
import type { StaffRole } from "./constants";
import { renderContent, sendAndLog, trySend, type OutContent } from "./whatsapp";

/**
 * Outbound messages to everyone the bot talks to. Rep messages go into the
 * MR's conversation; staff and doctor messages into StaffMessage. Sending is
 * best effort: a failure is logged, never thrown.
 */

export async function toRep(mr: { phone: string }, content: OutContent, requestRef?: string | null) {
  const result = await sendAndLog(mr.phone, content, "BOT");
  if (requestRef && !result.conversation.requestRef) {
    await prisma.conversation.update({ where: { id: result.conversation.id }, data: { requestRef } });
  }
  return result;
}

async function toContact(
  phone: string,
  actor: "COORDINATOR" | "DOCTOR",
  staffId: string | null,
  content: OutContent,
  requestRef?: string | null,
) {
  const sent = await trySend(phone, content);
  await prisma.staffMessage.create({
    data: {
      staffId,
      phone,
      direction: "OUT",
      actor,
      type: typeof content === "string" ? "TEXT" : "INTERACTIVE",
      body: renderContent(content),
      requestRef: requestRef ?? null,
      waMessageId: sent.ok ? sent.waMessageId : null,
      deliveryStatus: sent.ok ? "SENT" : "FAILED",
      metadata: sent.ok ? null : JSON.stringify({ error: sent.error, details: sent.details }),
    },
  });
  return sent.ok;
}

export const toStaff = (staff: Staff, content: OutContent, requestRef?: string | null) =>
  toContact(staff.phone, staff.role as StaffRole, staff.id, content, requestRef);

/** Message every active staff member with the role. Returns how many got it. */
export async function toRole(role: StaffRole, content: OutContent, requestRef?: string | null) {
  const staff = await prisma.staff.findMany({ where: { role, isActive: true } });
  const results = await Promise.all(staff.map((s) => toStaff(s, content, requestRef)));
  return results.filter(Boolean).length;
}

export async function toDoctor(doctor: Doctor, text: string, requestRef?: string | null) {
  if (!doctor.phone) return false;
  return toContact(doctor.phone, "DOCTOR", null, text, requestRef);
}

/** "+91 98765 43210" of the coordinators, for "please call" messages. */
export async function coordinatorContacts() {
  const pcs = await prisma.staff.findMany({ where: { role: "COORDINATOR", isActive: true }, orderBy: { createdAt: "asc" } });
  return pcs.map((p) => `${p.name}: +${p.phone}`).join(", ");
}
