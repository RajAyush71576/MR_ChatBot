import type { Prisma } from "@prisma/client";
import { prisma } from "../db";

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * The PC's own optional slot-sheet bookkeeping (Doctor/Slot). Not used by
 * the booking flow any more — appointment options are freeform, curated
 * manually by the PC — but the dashboard's doctor/slot pages still let the
 * PC track availability for their own reference.
 */
export async function freeSlots(doctorId: string, from: Date, to: Date, db: Db = prisma) {
  const slots = await db.slot.findMany({
    where: { doctorId, startAt: { gte: from, lt: to } },
    orderBy: { startAt: "asc" },
  });
  return slots.filter((s) => s.booked < s.capacity);
}
