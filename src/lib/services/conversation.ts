import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { IDLE_MINUTES, type Actor, type EndReason } from "../constants";
import type { LogMessageInput } from "../validation";
import { recordEvent } from "./events";
import { NotFoundError } from "./mr";

type Tx = Prisma.TransactionClient;

const idleMs = () => IDLE_MINUTES * 60_000;

async function closeConversation(
  tx: Tx,
  conv: { id: string; mrId: string },
  reason: EndReason,
  actor: Actor,
  endedAt: Date,
  note?: string | null,
) {
  const updated = await tx.conversation.update({
    where: { id: conv.id },
    data: { status: "CLOSED", endedAt, endReason: reason, endNote: note ?? null },
  });
  await recordEvent(
    {
      eventType: "CONVERSATION_ENDED",
      actor,
      mrId: conv.mrId,
      conversationId: conv.id,
      oldState: "OPEN",
      newState: "CLOSED",
      note: note ? `${reason}: ${note}` : reason,
      at: endedAt,
    },
    tx,
  );
  return updated;
}

/**
 * Log one message. Finds (or auto-creates) the MR by phone, finds the open
 * conversation (closing it first if it has gone idle) or starts a new one,
 * then appends the message. Safe to call twice with the same waMessageId.
 */
export async function logMessage(input: LogMessageInput) {
  if (input.waMessageId) {
    const dup = await prisma.message.findUnique({
      where: { waMessageId: input.waMessageId },
      include: { conversation: { include: { mr: true } } },
    });
    if (dup) {
      const { conversation, ...message } = dup;
      const { mr, ...conv } = conversation;
      return {
        duplicate: true,
        mrCreated: false,
        conversationStarted: false,
        mr,
        conversation: conv,
        message,
      };
    }
  }

  const at = input.timestamp ?? new Date();
  const actor: Actor = input.actor ?? (input.direction === "IN" ? "REP" : "BOT");

  return prisma.$transaction(async (tx) => {
    let mrCreated = false;
    let mr = await tx.mR.findUnique({ where: { phone: input.phone } });
    if (!mr) {
      mr = await tx.mR.create({
        data: { phone: input.phone, name: input.profileName?.trim() || null, source: "BOT" },
      });
      mrCreated = true;
      await recordEvent(
        {
          eventType: "MR_CREATED",
          actor: "BOT",
          mrId: mr.id,
          note: "Auto-created from first WhatsApp message",
          at,
        },
        tx,
      );
    }

    let conv = await tx.conversation.findFirst({
      where: { mrId: mr.id, status: "OPEN" },
      orderBy: { startedAt: "desc" },
    });

    if (conv && at.getTime() - conv.lastMessageAt.getTime() > idleMs()) {
      await closeConversation(tx, conv, "IDLE_TIMEOUT", "SYSTEM", conv.lastMessageAt);
      conv = null;
    }

    let conversationStarted = false;
    if (!conv) {
      conv = await tx.conversation.create({
        data: { mrId: mr.id, startedAt: at, lastMessageAt: at },
      });
      conversationStarted = true;
      await recordEvent(
        {
          eventType: "CONVERSATION_STARTED",
          actor,
          mrId: mr.id,
          conversationId: conv.id,
          newState: "OPEN",
          note: input.direction === "IN" ? "Started by MR" : "Started by bot",
          at,
        },
        tx,
      );
    }

    const message = await tx.message.create({
      data: {
        conversationId: conv.id,
        direction: input.direction,
        actor,
        type: input.type,
        body: input.body,
        fromNumber: input.direction === "IN" ? input.phone : null,
        toNumber: input.direction === "OUT" ? input.phone : null,
        waMessageId: input.waMessageId || null,
        deliveryStatus: input.deliveryStatus ?? (input.direction === "OUT" && input.waMessageId ? "SENT" : null),
        metadata: input.metadata === undefined ? null : JSON.stringify(input.metadata),
        createdAt: at,
      },
    });

    conv = await tx.conversation.update({
      where: { id: conv.id },
      data: {
        messageCount: { increment: 1 },
        // webhook retries can deliver out of order; keep the latest
        lastMessageAt: at > conv.lastMessageAt ? at : conv.lastMessageAt,
      },
    });

    return { duplicate: false, mrCreated, conversationStarted, mr, conversation: conv, message };
  });
}

export async function endConversation(
  id: string,
  reason: EndReason,
  actor: Actor,
  note?: string | null,
) {
  return prisma.$transaction(async (tx) => {
    const conv = await tx.conversation.findUnique({ where: { id } });
    if (!conv) throw new NotFoundError("Conversation not found");
    if (conv.status === "CLOSED") return conv;
    return closeConversation(tx, conv, reason, actor, new Date(), note);
  });
}

/** Close every open conversation idle longer than the configured window. */
export async function closeIdleConversations() {
  const cutoff = new Date(Date.now() - idleMs());
  const stale = await prisma.conversation.findMany({
    where: { status: "OPEN", lastMessageAt: { lt: cutoff } },
  });
  for (const conv of stale) {
    await prisma.$transaction((tx) =>
      closeConversation(tx, conv, "IDLE_TIMEOUT", "SYSTEM", conv.lastMessageAt),
    );
  }
  return stale.length;
}

const STATUS_RANK: Record<string, number> = { SENT: 1, DELIVERED: 2, READ: 3, FAILED: 4 };

/** Apply a WhatsApp delivery receipt. Statuses only move forward. */
export async function updateDeliveryStatus(waMessageId: string, status: string, errors?: unknown) {
  const msg =
    (await prisma.message.findUnique({ where: { waMessageId } })) ??
    (await prisma.staffMessage.findUnique({ where: { waMessageId } }));
  if (!msg) return null;
  if ((STATUS_RANK[status] ?? 0) <= (STATUS_RANK[msg.deliveryStatus ?? ""] ?? 0)) return msg;
  const metadata = errors
    ? JSON.stringify({ ...(msg.metadata ? JSON.parse(msg.metadata) : {}), deliveryErrors: errors })
    : undefined;
  const data = { deliveryStatus: status, metadata };
  // rep messages have a conversation; staff and doctor messages don't
  return "conversationId" in msg
    ? prisma.message.update({ where: { id: msg.id }, data })
    : prisma.staffMessage.update({ where: { id: msg.id }, data });
}
