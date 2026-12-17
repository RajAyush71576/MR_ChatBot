import { prisma } from "../db";
import type { Actor } from "../constants";
import type { MRCreateInput, MRUpdateInput } from "../validation";
import { recordEvent } from "./events";

export class ConflictError extends Error {}
export class NotFoundError extends Error {}

const TRACKED_FIELDS = [
  "phone",
  "name",
  "company",
  "companyAddress",
  "email",
  "territory",
  "designation",
  "employeeId",
  "division",
  "altContactPhone",
  "altContactEmail",
  "notes",
] as const;

export async function createMR(input: MRCreateInput, actor: Actor = "ADMIN") {
  const existing = await prisma.mR.findUnique({ where: { phone: input.phone } });
  if (existing) throw new ConflictError(`An MR with phone ${input.phone} already exists`);

  return prisma.$transaction(async (tx) => {
    const mr = await tx.mR.create({ data: { ...input, source: "MANUAL" } });
    await recordEvent(
      { eventType: "MR_CREATED", actor, mrId: mr.id, note: `${mr.name ?? mr.phone} registered` },
      tx,
    );
    return mr;
  });
}

export async function updateMR(id: string, input: MRUpdateInput, actor: Actor = "ADMIN") {
  const before = await prisma.mR.findUnique({ where: { id } });
  if (!before) throw new NotFoundError("MR not found");

  if (input.phone && input.phone !== before.phone) {
    const clash = await prisma.mR.findUnique({ where: { phone: input.phone } });
    if (clash) throw new ConflictError(`An MR with phone ${input.phone} already exists`);
  }

  const changed = TRACKED_FIELDS.filter(
    (f) => input[f] !== undefined && (input[f] ?? null) !== (before[f] ?? null),
  );
  const activeChanged = input.isActive !== undefined && input.isActive !== before.isActive;

  if (changed.length === 0 && !activeChanged) return before;

  return prisma.$transaction(async (tx) => {
    const mr = await tx.mR.update({ where: { id }, data: input });
    if (changed.length > 0) {
      await recordEvent(
        {
          eventType: "MR_UPDATED",
          actor,
          mrId: id,
          note: `Changed: ${changed.join(", ")}`,
          metadata: Object.fromEntries(changed.map((f) => [f, { from: before[f], to: mr[f] }])),
        },
        tx,
      );
    }
    if (activeChanged) {
      await recordEvent(
        {
          eventType: mr.isActive ? "MR_ACTIVATED" : "MR_DEACTIVATED",
          actor,
          mrId: id,
          oldState: before.isActive ? "ACTIVE" : "INACTIVE",
          newState: mr.isActive ? "ACTIVE" : "INACTIVE",
        },
        tx,
      );
    }
    return mr;
  });
}
