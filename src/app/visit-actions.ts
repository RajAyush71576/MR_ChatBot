"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { STAFF_ROLES } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { normalizePhone } from "@/lib/phone";
import {
  RequestError,
  addAppointmentOption,
  approveSelection,
  cancelAppointment,
  cancelDraftOrPending,
  currentOptionRound,
  decideReschedule,
  getRequest,
  rejectSelection,
  sendOptionsToMR,
} from "@/lib/services/visit";
import { addDays, istDate, weekday } from "@/lib/time";
import type { FormState } from "./actions";

const text = (fd: FormData, k: string) => ((fd.get(k) as string | null) ?? "").trim();

function optionalPhone(raw: string) {
  if (!raw) return { phone: null };
  const phone = normalizePhone(raw);
  return phone ? { phone } : { error: "Invalid phone number" };
}

// ---------- doctors & slot sheet ----------

export async function createDoctorAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const name = text(fd, "name");
  if (!name) return { error: "Name is required" };
  const p = optionalPhone(text(fd, "phone"));
  if (p.error) return { error: p.error };
  await prisma.doctor.create({ data: { name, department: text(fd, "department") || null, phone: p.phone } });
  refresh();
  return { ok: true };
}

export async function updateDoctorAction(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const name = text(fd, "name");
  if (!name) return { error: "Name is required" };
  const p = optionalPhone(text(fd, "phone"));
  if (p.error) return { error: p.error };
  await prisma.doctor.update({ where: { id }, data: { name, department: text(fd, "department") || null, phone: p.phone } });
  refresh();
  return { ok: true };
}

export async function setDoctorActiveAction(id: string, isActive: boolean) {
  await prisma.doctor.update({ where: { id }, data: { isActive } });
  refresh();
}

const slotsSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a start date"),
  days: z.coerce.number().int().min(1).max(60),
  start: z.string().regex(/^\d{1,2}:\d{2}$/, "Pick a start time"),
  count: z.coerce.number().int().min(1).max(40),
  interval: z.coerce.number().int().min(5).max(240),
  capacity: z.coerce.number().int().min(1).max(50),
});

/** Add a block of slots: N slots per day, every `interval` minutes, over `days` days. */
export async function addSlotsAction(doctorId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const parsed = slotsSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { from, days, start, count, interval, capacity } = parsed.data;
  const skipSundays = fd.get("skipSundays") === "on";
  const [h, m] = start.split(":").map(Number);

  let added = 0;
  let skipped = 0;
  for (let i = 0; i < days; i++) {
    const day = addDays(from, i);
    if (skipSundays && weekday(day) === 0) continue;
    const [y, mo, d] = day.split("-").map(Number);
    for (let k = 0; k < count; k++) {
      const startAt = istDate(y, mo, d, h, m + k * interval);
      const exists = await prisma.slot.findUnique({ where: { doctorId_startAt: { doctorId, startAt } } });
      if (exists) {
        skipped++;
        continue;
      }
      await prisma.slot.create({ data: { doctorId, startAt, durationMin: interval, capacity } });
      added++;
    }
  }
  refresh();
  return skipped ? { error: `${added} added, ${skipped} already existed` } : { ok: true };
}

export async function deleteSlotAction(id: string) {
  const slot = await prisma.slot.findUnique({ where: { id } });
  if (slot && slot.booked === 0) await prisma.slot.delete({ where: { id } });
  refresh();
}

export async function updateSlotCapacityAction(id: string, fd: FormData) {
  const capacity = Number(fd.get("capacity"));
  const slot = await prisma.slot.findUnique({ where: { id } });
  if (slot && Number.isInteger(capacity) && capacity >= Math.max(slot.booked, 1)) {
    await prisma.slot.update({ where: { id }, data: { capacity } });
  }
  refresh();
}

// ---------- staff ----------

export async function createStaffAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const name = text(fd, "name");
  const role = z.enum(STAFF_ROLES).safeParse(fd.get("role"));
  const phone = normalizePhone(text(fd, "phone"));
  if (!name) return { error: "Name is required" };
  if (!phone) return { error: "Invalid phone number" };
  if (!role.success) return { error: "Pick a role" };
  if (await prisma.staff.findUnique({ where: { phone } })) return { error: `+${phone} is already on the staff list` };
  await prisma.staff.create({ data: { name, phone, role: role.data } });
  refresh();
  return { ok: true };
}

export async function setStaffActiveAction(id: string, isActive: boolean) {
  await prisma.staff.update({ where: { id }, data: { isActive } });
  refresh();
}

// ---------- requests: PC curates appointment options ----------

const optionSchema = z.object({
  doctorName: z.string().trim().min(1, "Doctor name is required"),
  location: z.string().trim().optional(),
  instructions: z.string().trim().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  time: z.string().regex(/^\d{1,2}:\d{2}$/, "Pick a time"),
});

export async function addAppointmentOptionAction(visitRequestId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const parsed = optionSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { doctorName, location, instructions, date, time } = parsed.data;
  const [h, m] = time.split(":").map(Number);
  const [y, mo, d] = date.split("-").map(Number);
  const req = await getRequest({ id: visitRequestId });
  if (!req) return { error: "Request not found" };
  await addAppointmentOption(
    visitRequestId,
    {
      doctorName, location: location || null, instructions: instructions || null,
      scheduledAt: istDate(y, mo, d, h, m), rescheduleRequestId: currentOptionRound(req),
    },
    "Dashboard",
  );
  refresh();
  return { ok: true };
}

export async function sendOptionsAction(ref: string): Promise<FormState> {
  try {
    await sendOptionsToMR(ref, { actor: "ADMIN", name: "Dashboard" });
  } catch (e) {
    if (e instanceof RequestError) return { error: e.message };
    throw e;
  }
  refresh();
  return { ok: true };
}

export async function approveSelectionAction(ref: string): Promise<FormState> {
  const result = await approveSelection(ref, { actor: "ADMIN", name: "Dashboard" });
  refresh();
  return result.ok ? { ok: true } : { error: result.error };
}

export async function rejectSelectionAction(ref: string): Promise<FormState> {
  const result = await rejectSelection(ref, { actor: "ADMIN", name: "Dashboard" });
  refresh();
  return result.ok ? { ok: true } : { error: result.error };
}

export async function decideRescheduleAction(ref: string, approve: boolean): Promise<FormState> {
  const result = await decideReschedule(ref, approve, { actor: "ADMIN", name: "Dashboard" });
  refresh();
  return result.ok ? { ok: true } : { error: result.error };
}

export async function withdrawRequestAction(ref: string): Promise<FormState> {
  try {
    await cancelDraftOrPending(ref, "ADMIN", "Withdrawn from dashboard");
  } catch (e) {
    if (e instanceof RequestError) return { error: e.message };
    throw e;
  }
  refresh();
  return { ok: true };
}

export async function cancelAppointmentAction(ref: string): Promise<FormState> {
  try {
    await cancelAppointment(ref, "ADMIN", "Cancelled from dashboard");
  } catch (e) {
    if (e instanceof RequestError) return { error: e.message };
    throw e;
  }
  refresh();
  return { ok: true };
}
