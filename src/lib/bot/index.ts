import { prisma } from "../db";
import { MSG } from "../messages";
import { toRep } from "../notify";
import { logMessage } from "../services/conversation";
import { markRead, type InboundMessage } from "../whatsapp";
import { handleRep } from "./rep";
import { handleStaff, isStaffCommand } from "./staff";

/**
 * Entry point for every inbound WhatsApp message. Staff numbers (Purchase
 * Coordinators) get the staff flow, doctors are logged without a reply, and
 * everyone else is a rep. A number registered as both (handy for testing
 * with one phone) is treated as staff only for staff buttons and commands.
 */

const autoReply = () => process.env.BOT_AUTO_REPLY !== "false";

async function isDuplicate(waMessageId: string) {
  const [m, s] = await Promise.all([
    prisma.message.findUnique({ where: { waMessageId }, select: { id: true } }),
    prisma.staffMessage.findUnique({ where: { waMessageId }, select: { id: true } }),
  ]);
  return Boolean(m || s);
}

export async function handleInbound(msg: InboundMessage) {
  if (await isDuplicate(msg.id)) return;

  const staff = await prisma.staff.findUnique({ where: { phone: msg.from } });
  if (staff?.isActive) {
    const alsoRep = await prisma.mR.findUnique({ where: { phone: msg.from }, select: { id: true } });
    if (!alsoRep || (await isStaffCommand(staff, msg))) {
      void markRead(msg.id);
      if (!autoReply()) {
        await prisma.staffMessage.create({
          data: { staffId: staff.id, phone: staff.phone, direction: "IN", actor: staff.role, type: msg.type, body: msg.body, waMessageId: msg.id },
        });
        return;
      }
      return handleStaff(staff, msg);
    }
  }

  // Doctors only receive FYIs; their replies are logged, never answered.
  const doctor = await prisma.doctor.findFirst({ where: { phone: msg.from } });
  if (doctor && !(await prisma.mR.findUnique({ where: { phone: msg.from }, select: { id: true } }))) {
    void markRead(msg.id);
    await prisma.staffMessage.create({
      data: {
        phone: msg.from, direction: "IN", actor: "DOCTOR", type: msg.type, body: msg.body,
        waMessageId: msg.id, metadata: JSON.stringify(msg.raw), createdAt: msg.timestamp,
      },
    });
    return;
  }

  const result = await logMessage({
    phone: msg.from,
    direction: "IN",
    type: msg.type,
    body: msg.body,
    waMessageId: msg.id,
    timestamp: msg.timestamp,
    profileName: msg.profileName,
    metadata: msg.raw,
  });
  if (result.duplicate) return;

  void markRead(msg.id);
  if (!autoReply()) return;

  const { mr, conversation, conversationStarted } = result;
  if (!mr.isActive) {
    if (conversationStarted) await toRep(mr, MSG.notRegistered);
    return;
  }

  const text = msg.body.trim();
  await handleRep(
    { mr, conv: conversation, conversationStarted, now: new Date() },
    { text, norm: text.toLowerCase().replace(/[.!]+$/, ""), replyId: msg.replyId, type: msg.type, mediaId: msg.mediaId },
  );
}
