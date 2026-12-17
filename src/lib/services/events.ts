import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import type { Actor, EventType } from "../constants";

type Db = Prisma.TransactionClient | typeof prisma;

export interface RecordEventArgs {
  eventType: EventType;
  actor: Actor;
  mrId?: string | null;
  conversationId?: string | null;
  requestRef?: string | null;
  oldState?: string | null;
  newState?: string | null;
  note?: string | null;
  metadata?: unknown;
  at?: Date;
}

export function recordEvent(args: RecordEventArgs, db: Db = prisma) {
  const { metadata, at, ...rest } = args;
  return db.activityEvent.create({
    data: {
      ...rest,
      createdAt: at,
      metadata: metadata === undefined ? null : JSON.stringify(metadata),
    },
  });
}
