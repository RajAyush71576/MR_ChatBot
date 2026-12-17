import type { MR, Prisma } from "@prisma/client";
import { prisma } from "../db";
import { RULES, type Actor, type AppointmentStatus, type EventType, type RequestStatus } from "../constants";
import { humanize } from "../format";
import { MSG, type AppointmentView } from "../messages";
import { coordinatorContacts, toDoctor, toRep, toRole } from "../notify";
import { HOUR, dayKey, fmtDay } from "../time";
import { closeIdleConversations, endConversation } from "./conversation";
import { recordEvent } from "./events";

/**
 * Visit request / appointment / follow-up life cycle. Every state change
 * goes through transitionRequest()/transitionAppointment(), which check the
 * move is allowed and log one event — same guarded-update pattern as before
 * (`where: {id, <status col>: <current>}` so a stale write fails instead of
 * silently overwriting newer state).
 */

type Tx = Prisma.TransactionClient;

const requestInclude = {
  mr: true,
  options: { orderBy: { offeredAt: "asc" as const } },
  appointment: {
    include: {
      selectedOption: true,
      pendingOption: true,
      rescheduleRequests: { orderBy: { requestedAt: "desc" as const }, take: 1 },
      followUp: true,
      feedback: true,
    },
  },
} satisfies Prisma.VisitRequestInclude;
export type FullRequest = Prisma.VisitRequestGetPayload<{ include: typeof requestInclude }>;
export type FullAppointment = NonNullable<FullRequest["appointment"]>;

/** Merge the parent request's rep-facing fields onto its appointment, for MSG template functions. */
export function apptView(req: FullRequest) {
  if (!req.appointment) throw new RequestError(`${req.ref} has no appointment`);
  return { ...req.appointment, ref: req.ref, purpose: req.purpose, requestedPersonType: req.requestedPersonType, mr: req.mr };
}

export class RequestError extends Error {}

const REQUEST_ALLOWED: Record<RequestStatus, RequestStatus[]> = {
  DRAFT: ["SUBMITTED", "CANCELLED", "CLOSED"],
  SUBMITTED: ["OPTIONS_SENT", "ESCALATED", "CANCELLED", "CLOSED"],
  ESCALATED: ["OPTIONS_SENT", "CANCELLED", "CLOSED"],
  OPTIONS_SENT: ["AWAITING_PC_APPROVAL", "CANCELLED"],
  AWAITING_PC_APPROVAL: ["CONFIRMED", "OPTIONS_SENT", "CANCELLED"],
  // Reschedule-approved re-opens the options round; direct cancel stays available.
  CONFIRMED: ["OPTIONS_SENT", "CANCELLED"],
  CANCELLED: [],
  CLOSED: [],
};

const APPOINTMENT_ALLOWED: Record<AppointmentStatus, AppointmentStatus[]> = {
  SELECTED_PENDING_APPROVAL: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["RESCHEDULE_REQUESTED", "CANCELLED"],
  RESCHEDULE_REQUESTED: ["SELECTED_PENDING_APPROVAL", "CANCELLED"],
  CANCELLED: [],
};

async function transitionRequest(
  tx: Tx,
  req: { id: string; ref: string; requestStatus: string; mrId: string; conversationId: string | null },
  to: RequestStatus,
  opts: { actor: Actor; eventType?: EventType; note?: string; data?: Prisma.VisitRequestUncheckedUpdateInput },
) {
  if (!REQUEST_ALLOWED[req.requestStatus as RequestStatus]?.includes(to)) {
    throw new RequestError(`${req.ref} is ${humanize(req.requestStatus)} and can't move to ${humanize(to)}`);
  }
  const updated = await tx.visitRequest
    .update({ where: { id: req.id, requestStatus: req.requestStatus }, data: { ...opts.data, requestStatus: to } })
    .catch(() => {
      throw new RequestError(`${req.ref} changed while this was being processed`);
    });
  await recordEvent(
    {
      eventType: opts.eventType ?? "STATE_CHANGE",
      actor: opts.actor,
      mrId: req.mrId,
      conversationId: req.conversationId,
      requestRef: req.ref,
      oldState: req.requestStatus,
      newState: to,
      note: opts.note ?? null,
    },
    tx,
  );
  return updated;
}

async function transitionAppointment(
  tx: Tx,
  appt: { id: string; appointmentStatus: string },
  to: AppointmentStatus,
  ref: string,
  mrId: string,
  opts: { actor: Actor; eventType?: EventType; note?: string; data?: Prisma.AppointmentUncheckedUpdateInput },
) {
  if (!APPOINTMENT_ALLOWED[appt.appointmentStatus as AppointmentStatus]?.includes(to)) {
    throw new RequestError(`Appointment for ${ref} is ${humanize(appt.appointmentStatus)} and can't move to ${humanize(to)}`);
  }
  const updated = await tx.appointment
    .update({ where: { id: appt.id, appointmentStatus: appt.appointmentStatus }, data: { ...opts.data, appointmentStatus: to } })
    .catch(() => {
      throw new RequestError(`${ref}'s appointment changed while this was being processed`);
    });
  await recordEvent(
    {
      eventType: opts.eventType ?? "STATE_CHANGE",
      actor: opts.actor,
      mrId,
      requestRef: ref,
      oldState: appt.appointmentStatus,
      newState: to,
      note: opts.note ?? null,
    },
    tx,
  );
  return updated;
}

export const getRequest = (where: Prisma.VisitRequestWhereUniqueInput) =>
  prisma.visitRequest.findUnique({ where, include: requestInclude });

const reload = async (id: string) => (await getRequest({ id }))!;

export const getDraft = (mrId: string) =>
  prisma.visitRequest.findFirst({ where: { mrId, requestStatus: "DRAFT" }, orderBy: { createdAt: "desc" }, include: requestInclude });

async function newRef(tx: Tx) {
  const prefix = `REQ-${dayKey(new Date()).slice(0, 4)}-`;
  const last = await tx.visitRequest.findFirst({ where: { ref: { startsWith: prefix } }, orderBy: { ref: "desc" } });
  const n = last ? Number(last.ref.slice(prefix.length)) + 1 : 1;
  return prefix + String(n).padStart(4, "0");
}

/** Close the rep's open chat once a request reaches a resting point. */
async function closeRepChat(req: { mrId: string; ref: string }, reason: Parameters<typeof endConversation>[1], note: string) {
  const conv = await prisma.conversation.findFirst({ where: { mrId: req.mrId, status: "OPEN" } });
  if (conv && (!conv.requestRef || conv.requestRef === req.ref)) {
    await endConversation(conv.id, reason, "BOT", note);
  }
}

const pcButtons = (ref: string, kind: "approve" | "resched") => [
  { id: `pc:${kind}:${ref}`, title: "Approve" },
  { id: `pc:${kind}_reject:${ref}`, title: "Reject" },
];

// ---------- intake: purpose + doctor preference ----------

/** Resume the rep's draft, or start a new one. */
export async function startDraft(mr: MR, conversationId: string) {
  const existing = await getDraft(mr.id);
  if (existing) return existing;
  const req = await prisma.$transaction(async (tx) => {
    const created = await tx.visitRequest.create({ data: { ref: await newRef(tx), mrId: mr.id, conversationId } });
    await recordEvent(
      { eventType: "STATE_CHANGE", actor: "REP", mrId: mr.id, conversationId, requestRef: created.ref, newState: "DRAFT", note: "Request started" },
      tx,
    );
    return created;
  });
  await prisma.conversation.update({ where: { id: conversationId }, data: { requestRef: req.ref } });
  return reload(req.id);
}

export async function updateDraft(
  id: string,
  data: Pick<Prisma.VisitRequestUncheckedUpdateInput, "purpose" | "requestedPersonType" | "doctorPreferenceMode" | "doctorPreferenceName">,
) {
  await prisma.visitRequest.update({ where: { id, requestStatus: "DRAFT" }, data });
  return reload(id);
}

export async function abandonDraft(req: { id: string; ref: string; requestStatus: string; mrId: string; conversationId: string | null }, actor: Actor, note: string) {
  await prisma.$transaction((tx) =>
    transitionRequest(tx, req, "CLOSED", { actor, note, data: { closeReason: "ABANDONED" } }),
  );
}

/** Submit a complete draft: straight to the PC, no notice-check in the new flow. */
export async function submitDraft(req: FullRequest, now = new Date()) {
  if (!req.purpose || !req.doctorPreferenceMode) throw new RequestError("Request is incomplete");
  await prisma.$transaction((tx) =>
    transitionRequest(tx, req, "SUBMITTED", {
      actor: "REP", eventType: "REQUEST", note: "Sent to Purchase Coordinator",
      data: { submittedAt: now, pcNotifiedAt: now },
    }),
  );
  const full = await reload(req.id);
  await toRep(full.mr, MSG.submitted(full), full.ref);
  const sent = await toRole("COORDINATOR", MSG.newRequestToPC(full), full.ref);
  if (!sent) {
    await recordEvent({
      eventType: "NOTE", actor: "SYSTEM", mrId: full.mrId, requestRef: full.ref,
      note: "No coordinator could be messaged; curate options from the dashboard",
    });
  }
  return full;
}

// ---------- PC curates options ----------

export async function addAppointmentOption(
  visitRequestId: string,
  data: { doctorName: string; location?: string | null; instructions?: string | null; scheduledAt: Date; rescheduleRequestId?: string | null },
  offeredBy: string,
) {
  return prisma.appointmentOption.create({
    data: {
      visitRequestId,
      doctorName: data.doctorName,
      location: data.location ?? null,
      instructions: data.instructions ?? null,
      scheduledAt: data.scheduledAt,
      rescheduleRequestId: data.rescheduleRequestId ?? null,
      offeredBy,
    },
  });
}

/**
 * Which reschedule round new/current options belong to: the latest
 * RescheduleRequest, unless it was REJECTED (in which case the appointment
 * is cancelled anyway and there's no live round) — null means the original,
 * pre-reschedule round. Note this is NOT the same as "awaiting PC review"
 * (that's PENDING_REVIEW specifically) — by the time options are being
 * curated for a reschedule, the PC has already approved it.
 */
export function currentOptionRound(req: FullRequest): string | null {
  const latest = req.appointment?.rescheduleRequests[0];
  return latest && latest.status !== "REJECTED" ? latest.id : null;
}

/**
 * Send the currently-offered round of options to the MR. Handles both the
 * first send (SUBMITTED/ESCALATED → OPTIONS_SENT) and a resend — e.g. after
 * a rejected selection, or after a reschedule approval already moved
 * requestStatus to OPTIONS_SENT — where there's nothing left to transition.
 */
export async function sendOptionsToMR(ref: string, actor: { actor: Actor; name: string }) {
  const req = await getRequest({ ref });
  if (!req) throw new RequestError(`${ref} not found`);
  if (!["SUBMITTED", "ESCALATED", "OPTIONS_SENT"].includes(req.requestStatus)) {
    throw new RequestError(`${ref} is ${humanize(req.requestStatus)} and can't receive appointment options`);
  }
  const openRound = currentOptionRound(req);
  const options = req.options.filter((o) => (o.rescheduleRequestId ?? null) === openRound);
  if (!options.length) throw new RequestError("Add at least one appointment option first");

  if (req.requestStatus !== "OPTIONS_SENT") {
    await prisma.$transaction((tx) =>
      transitionRequest(tx, req, "OPTIONS_SENT", {
        actor: actor.actor, eventType: "OPTIONS_OFFERED", note: `${options.length} option(s) sent by ${actor.name}`,
      }),
    );
  } else {
    await recordEvent({ eventType: "OPTIONS_OFFERED", actor: actor.actor, mrId: req.mrId, requestRef: ref, note: `${options.length} option(s) re-sent by ${actor.name}` });
  }
  const full = await reload(req.id);
  const view: AppointmentView = {
    ref: full.ref, purpose: full.purpose, requestedPersonType: full.requestedPersonType, mr: full.mr, selectedOption: null,
  };
  if (options.length === 1) {
    const only = options[0];
    await toRep(full.mr, {
      text: MSG.proposedAppointment(view, only),
      buttons: [
        { id: `rep:option:${only.id}`, title: "Confirm Visit" },
        ...(full.modifyUsed ? [] : [{ id: `rep:modify:${only.id}`, title: "Modify Visit Slot" }]),
        { id: `rep:declineoptions:${full.ref}`, title: "Cancel Visit" },
      ],
    }, full.ref);
  } else {
    await toRep(full.mr, {
      text: MSG.optionsIntro,
      list: {
        button: "Choose a visit",
        rows: options.map((o) => ({
          id: `rep:viewoption:${o.id}`,
          title: o.doctorName,
          description: `${new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" }).format(o.scheduledAt)}${o.location ? ` · ${o.location}` : ""}`,
        })),
      },
    }, full.ref);
  }
  return full;
}

// ---------- MR selects an option ----------

export async function selectOption(ref: string, optionId: string, now = new Date()) {
  const req = await getRequest({ ref });
  if (!req || req.requestStatus !== "OPTIONS_SENT") throw new RequestError(`${ref} is not awaiting a selection`);
  const option = req.options.find((o) => o.id === optionId);
  if (!option) throw new RequestError("That option is no longer available");

  await prisma.$transaction(async (tx) => {
    if (req.appointment) {
      await transitionAppointment(tx, req.appointment, "SELECTED_PENDING_APPROVAL", ref, req.mrId, {
        actor: "REP", eventType: "OPTION_SELECTED", note: `Selected ${option.doctorName}`,
        data: { pendingOptionId: option.id, pendingSelectedAt: now },
      });
    } else {
      const appt = await tx.appointment.create({
        data: { visitRequestId: req.id, pendingOptionId: option.id, pendingSelectedAt: now, appointmentStatus: "SELECTED_PENDING_APPROVAL" },
      });
      await recordEvent(
        { eventType: "OPTION_SELECTED", actor: "REP", mrId: req.mrId, requestRef: ref, newState: "SELECTED_PENDING_APPROVAL", note: `Selected ${option.doctorName}` },
        tx,
      );
      void appt;
    }
    await transitionRequest(tx, req, "AWAITING_PC_APPROVAL", { actor: "REP", note: `Selected ${option.doctorName}` });
  });

  if (option.preApproved) {
    // The PC already agreed to this exact date/time via the modify-slot flow — skip the approval round.
    const result = await approveSelection(ref, { actor: "SYSTEM", name: "Purchase Coordinator (pre-approved)" }, now);
    if (!result.ok) throw new RequestError(result.error);
    return result.req;
  }

  const full = await reload(req.id);
  await toRep(full.mr, MSG.selectionSent, full.ref);
  const kind = full.appointment?.appointmentStatus === "RESCHEDULE_REQUESTED" ? "resched" : "approve";
  await toRole("COORDINATOR", { text: MSG.pcSelectionNotify(apptView(full), full.appointment!.pendingOption!), buttons: pcButtons(full.ref, kind) }, full.ref);
  return full;
}

/**
 * MR asks for a different date than a proposed (not yet selected) option,
 * instead of confirming or cancelling. One-time per request — once used,
 * later proposals for this request no longer offer "Modify Visit Slot".
 */
export async function requestSlotModification(ref: string, optionId: string, preferredDay: string) {
  const req = await getRequest({ ref });
  if (!req || req.requestStatus !== "OPTIONS_SENT") throw new RequestError(`${ref} is not awaiting a selection`);
  if (req.modifyUsed) throw new RequestError(`${ref} has already had its visit slot modified once`);
  const option = req.options.find((o) => o.id === optionId);
  if (!option) throw new RequestError("That option is no longer available");

  await prisma.visitRequest.update({ where: { id: req.id }, data: { modifyUsed: true } });
  await recordEvent({
    eventType: "MODIFICATION_REQUESTED", actor: "REP", mrId: req.mrId, requestRef: ref,
    note: `Preferred date: ${fmtDay(preferredDay)} (was ${option.doctorName}, ${option.scheduledAt.toISOString()})`,
  });
  await toRep(req.mr, MSG.modifySlotSent, ref);
  await toRole("COORDINATOR", {
    text: MSG.pcModifySlotNotify(req, option, preferredDay),
    buttons: [
      { id: `pc:modifyconfirm:${ref}:${optionId}:${preferredDay}`, title: "Confirm Request" },
      { id: `pc:modifydecline:${ref}`, title: "Cancel Request" },
    ],
  }, ref);
  return req;
}

// ---------- PC approves / rejects the selection ----------

export type DecisionResult = { ok: true; req: FullRequest } | { ok: false; req?: FullRequest; error: string };

export async function approveSelection(ref: string, by: { actor: Actor; name: string }, now = new Date()): Promise<DecisionResult> {
  const req = await getRequest({ ref });
  if (!req || req.requestStatus !== "AWAITING_PC_APPROVAL" || !req.appointment?.pendingOptionId) {
    return { ok: false, req: req ?? undefined, error: `${ref} has no pending selection to approve` };
  }
  await prisma.$transaction(async (tx) => {
    await transitionAppointment(tx, req.appointment!, "CONFIRMED", ref, req.mrId, {
      actor: by.actor, eventType: "APPROVAL", note: `Approved by ${by.name}`,
      data: { selectedOptionId: req.appointment!.pendingOptionId, pendingOptionId: null, pcApprovedAt: now, pcApprovedBy: by.name },
    });
    await transitionRequest(tx, req, "CONFIRMED", { actor: by.actor, note: `Approved by ${by.name}` });
  });

  const full = await reload(req.id);
  const view = apptView(full);
  const option = full.appointment!.selectedOption!;
  const doctor = await prisma.doctor.findFirst({ where: { name: option.doctorName, phone: { not: null } } });
  if (doctor) await toDoctor(doctor, MSG.doctorFyi(view), full.ref);
  await toRep(full.mr, {
    text: MSG.confirmed(view),
    buttons: [
      { id: `rep:resched:${full.ref}`, title: "Reschedule Visit" },
      { id: `rep:cancel:${full.ref}`, title: "Cancel Visit" },
    ],
  }, full.ref);
  await closeRepChat(full, "COMPLETED", `${full.ref}: appointment confirmed`);
  return { ok: true, req: full };
}

export async function rejectSelection(ref: string, by: { actor: Actor; name: string }): Promise<DecisionResult> {
  const req = await getRequest({ ref });
  if (!req || req.requestStatus !== "AWAITING_PC_APPROVAL" || !req.appointment) {
    return { ok: false, req: req ?? undefined, error: `${ref} has no pending selection to reject` };
  }
  const neverConfirmed = !req.appointment.selectedOptionId;

  await prisma.$transaction(async (tx) => {
    if (neverConfirmed) {
      await tx.appointment.delete({ where: { id: req.appointment!.id } });
      await recordEvent({ eventType: "REJECTION", actor: by.actor, mrId: req.mrId, requestRef: ref, note: `Selection rejected by ${by.name}` }, tx);
    } else {
      await transitionAppointment(tx, req.appointment!, "RESCHEDULE_REQUESTED", ref, req.mrId, {
        actor: by.actor, eventType: "REJECTION", note: `Reselection rejected by ${by.name}`,
        data: { pendingOptionId: null, pendingSelectedAt: null },
      });
    }
    await transitionRequest(tx, req, "OPTIONS_SENT", { actor: by.actor, note: `Rejected by ${by.name}` });
  });

  const full = await reload(req.id);
  await toRep(full.mr, MSG.selectionRejected, full.ref);
  return { ok: true, req: full };
}

// ---------- reschedule ----------

export async function requestReschedule(ref: string, reason: string, now = new Date()) {
  const req = await getRequest({ ref });
  if (!req || req.requestStatus !== "CONFIRMED" || !req.appointment || req.appointment.appointmentStatus !== "CONFIRMED") {
    throw new RequestError(`${ref} isn't an active confirmed appointment`);
  }
  await prisma.$transaction(async (tx) => {
    await tx.rescheduleRequest.create({ data: { appointmentId: req.appointment!.id, reason, requestedAt: now } });
    await transitionAppointment(tx, req.appointment!, "RESCHEDULE_REQUESTED", ref, req.mrId, {
      actor: "REP", eventType: "RESCHEDULE_REQUESTED", note: reason,
    });
  });
  const full = await reload(req.id);
  await toRep(full.mr, MSG.rescheduleSent, full.ref);
  await toRole("COORDINATOR", { text: MSG.pcRescheduleNotify(reason, apptView(full)), buttons: pcButtons(full.ref, "resched") }, full.ref);
  return full;
}

export async function decideReschedule(ref: string, approve: boolean, by: { actor: Actor; name: string }, now = new Date()): Promise<DecisionResult> {
  const req = await getRequest({ ref });
  const rr = req?.appointment?.rescheduleRequests[0];
  if (!req || !req.appointment || !rr || rr.status !== "PENDING_REVIEW") {
    return { ok: false, req: req ?? undefined, error: `${ref} has no reschedule request awaiting review` };
  }

  if (!approve) {
    await prisma.$transaction(async (tx) => {
      await tx.rescheduleRequest.update({ where: { id: rr.id }, data: { status: "REJECTED", resolvedAt: now, resolvedBy: by.name } });
      await transitionAppointment(tx, req.appointment!, "CANCELLED", ref, req.mrId, {
        actor: by.actor, eventType: "RESCHEDULE_REJECTED", note: `Reschedule rejected by ${by.name}; original visit cancelled`,
        data: { cancelReason: "Reschedule rejected by PC", cancelledBy: by.name, cancelledAt: now },
      });
      await transitionRequest(tx, req, "CANCELLED", { actor: by.actor, note: "Reschedule rejected; visit cancelled" });
    });
    const full = await reload(req.id);
    await toRep(full.mr, MSG.rescheduleRejected, full.ref);
    await closeRepChat(full, "CANCELLED", `${full.ref}: reschedule rejected, visit cancelled`);
    return { ok: true, req: full };
  }

  await prisma.$transaction(async (tx) => {
    await tx.rescheduleRequest.update({ where: { id: rr.id }, data: { status: "APPROVED", resolvedAt: now, resolvedBy: by.name } });
    await recordEvent({ eventType: "RESCHEDULE_APPROVED", actor: by.actor, mrId: req.mrId, requestRef: ref, note: `Reschedule approved by ${by.name}` }, tx);
    await transitionRequest(tx, req, "OPTIONS_SENT", { actor: by.actor, note: `Reschedule approved by ${by.name}; new options pending` });
  });
  const full = await reload(req.id);
  await toRep(full.mr, MSG.rescheduleApproved, full.ref);
  await toRole("COORDINATOR", { text: MSG.pcAddOptionsPrompt(full), buttons: [{ id: `pc:addoptions:${full.ref}`, title: "Add options" }] }, full.ref);
  return { ok: true, req: full };
}

// ---------- cancellation ----------

export async function cancelDraftOrPending(ref: string, actor: Actor, note?: string) {
  const req = await getRequest({ ref });
  if (!req) throw new RequestError(`${ref} not found`);
  if (!["DRAFT", "SUBMITTED", "OPTIONS_SENT", "AWAITING_PC_APPROVAL", "ESCALATED"].includes(req.requestStatus)) {
    throw new RequestError(`${ref} is ${humanize(req.requestStatus)} and can't be withdrawn this way`);
  }
  await prisma.$transaction(async (tx) => {
    if (req.appointment) await tx.appointment.delete({ where: { id: req.appointment.id } });
    await transitionRequest(tx, req, "CANCELLED", { actor, eventType: "CANCELLATION", note: note ?? "Withdrawn" });
  });
  const full = await reload(req.id);
  if (actor === "REP") await toRep(full.mr, MSG.draftCancelled, full.ref);
  await toRole("COORDINATOR", MSG.pcWithdrawnNotice(full), full.ref);
  await closeRepChat(full, "CANCELLED", `${full.ref} withdrawn`);
  return full;
}

export async function cancelAppointment(ref: string, actor: Actor, reason: string | null, now = new Date()) {
  const req = await getRequest({ ref });
  if (!req || req.requestStatus !== "CONFIRMED" || !req.appointment || req.appointment.appointmentStatus !== "CONFIRMED") {
    throw new RequestError(`${ref} has no active confirmed appointment to cancel`);
  }
  if (req.appointment.selectedOption && req.appointment.selectedOption.scheduledAt < now) {
    throw new RequestError(MSG.tooLateToChange);
  }

  await prisma.$transaction(async (tx) => {
    await transitionAppointment(tx, req.appointment!, "CANCELLED", ref, req.mrId, {
      actor, eventType: "CANCELLATION", note: reason ?? "Cancelled",
      data: { cancelReason: reason, cancelledBy: actor, cancelledAt: now },
    });
    await transitionRequest(tx, req, "CANCELLED", { actor, note: "Appointment cancelled" });
  });

  const full = await reload(req.id);
  const appt = full.appointment!;
  const view = apptView(full);
  if (actor === "REP") await toRep(full.mr, MSG.cancelDone, full.ref);
  await toRole("COORDINATOR", MSG.pcCancelNotice(view, reason), full.ref);
  const doctor = appt.selectedOption && await prisma.doctor.findFirst({ where: { name: appt.selectedOption.doctorName, phone: { not: null } } });
  if (doctor && appt.selectedOption) await toDoctor(doctor, MSG.doctorCancel(view, new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata" }).format(appt.selectedOption.scheduledAt)), full.ref);
  await closeRepChat(full, "CANCELLED", `${full.ref} cancelled`);
  return full;
}

// ---------- post-visit follow-up ----------

export async function recordFollowUpAnswer(ref: string, met: boolean, now = new Date()) {
  const req = await getRequest({ ref });
  if (!req?.appointment?.followUp || req.appointment.followUp.followUpStatus !== "QUESTION_SENT") return null;
  await prisma.followUp.update({
    where: { id: req.appointment.followUp.id },
    data: { followUpStatus: met ? "MEETING_COMPLETED" : "MEETING_NOT_COMPLETED", answeredAt: now },
  });
  await recordEvent({ eventType: "OUTCOME", actor: "REP", mrId: req.mrId, requestRef: ref, note: met ? "Meeting completed" : "Meeting not completed" });
  if (met) await toRep(req.mr, MSG.askFeedback, ref);
  else await toRep(req.mr, MSG.askNotCompletedReason, ref);
  return reload(req.id);
}

export async function recordFeedback(ref: string, text: string) {
  const req = await getRequest({ ref });
  if (!req?.appointment) throw new RequestError(`${ref} has no appointment`);
  await prisma.feedback.create({ data: { appointmentId: req.appointment.id, text } });
  await recordEvent({ eventType: "FEEDBACK_SUBMITTED", actor: "REP", mrId: req.mrId, requestRef: ref });
  await toRep(req.mr, MSG.feedbackThanks, ref);
  return reload(req.id);
}

export async function recordNotCompletedReason(ref: string, reason: string) {
  const req = await getRequest({ ref });
  if (!req?.appointment?.followUp) throw new RequestError(`${ref} has no follow-up`);
  await prisma.followUp.update({ where: { id: req.appointment.followUp.id }, data: { notCompletedReason: reason } });
  await toRep(req.mr, { text: MSG.offerPostVisitReschedule, buttons: [{ id: `rep:postresched:yes:${ref}`, title: "Yes" }, { id: `rep:postresched:no:${ref}`, title: "No" }] }, ref);
  return reload(req.id);
}

export async function closePostVisitFollowUp(ref: string, wantsReschedule: boolean) {
  const req = await getRequest({ ref });
  if (!req?.appointment?.followUp) throw new RequestError(`${ref} has no follow-up`);
  if (wantsReschedule) {
    await prisma.followUp.update({ where: { id: req.appointment.followUp.id }, data: { followUpStatus: "RESCHEDULE_REQUESTED_POST_VISIT" } });
    const reason = req.appointment.followUp.notCompletedReason ?? "Follow-up requested after an incomplete meeting";
    return requestReschedule(ref, reason);
  }
  await prisma.followUp.update({ where: { id: req.appointment.followUp.id }, data: { followUpStatus: "CLOSED_NO_ACTION" } });
  await toRep(req.mr, MSG.postVisitClosedThanks, ref);
  return reload(req.id);
}

const followUpButtons = (ref: string) => [
  { id: `rep:followup:yes:${ref}`, title: "Yes" },
  { id: `rep:followup:no:${ref}`, title: "No" },
];

/**
 * Timed rules, run every minute by the scheduler (and /api/cron/tick):
 * the single 4h PC reminder, the 24h wall-clock escalation to the MR, the
 * post-visit question, and stale-draft / idle-conversation cleanup.
 */
export async function runScheduledJobs(now = new Date()) {
  const counts = { reminders: 0, escalations: 0, followUpAsks: 0, draftsClosed: 0, idleClosed: 0 };

  // 4h/24h wall-clock, anchored on pcNotifiedAt, only while still SUBMITTED
  // (reaching OPTIONS_SENT means the PC responded, which cancels both clocks).
  const submitted = await prisma.visitRequest.findMany({ where: { requestStatus: "SUBMITTED", pcNotifiedAt: { not: null } }, include: requestInclude });
  for (const req of submitted) {
    const hoursWaited = (now.getTime() - req.pcNotifiedAt!.getTime()) / HOUR;
    if (req.reminderSentAt && hoursWaited >= RULES.pcEscalationAfterHours) {
      await prisma.$transaction((tx) =>
        transitionRequest(tx, req, "ESCALATED", {
          actor: "SYSTEM", eventType: "ESCALATION", note: `No PC response within ${RULES.pcEscalationAfterHours}h`,
          data: { escalatedAt: now },
        }),
      );
      await toRep(req.mr, MSG.escalation(await coordinatorContacts()), req.ref);
      counts.escalations++;
    } else if (!req.reminderSentAt && hoursWaited >= RULES.pcReminderAfterHours) {
      const { count } = await prisma.visitRequest.updateMany({
        where: { id: req.id, requestStatus: "SUBMITTED", reminderSentAt: null },
        data: { reminderSentAt: now },
      });
      if (!count) continue;
      await recordEvent({ eventType: "REMINDER", actor: "BOT", mrId: req.mrId, requestRef: req.ref, note: "Reminder sent to Purchase Coordinator" });
      await toRole("COORDINATOR", MSG.pcReminder(req), req.ref);
      counts.reminders++;
    }
  }

  // Post-visit question: followUpAfterMinutes after the confirmed appointment's scheduled time.
  const confirmed = await prisma.appointment.findMany({
    where: { appointmentStatus: "CONFIRMED", followUp: null, selectedOption: { isNot: null } },
    include: { selectedOption: true, visitRequest: { include: { mr: true } } },
  });
  for (const appt of confirmed) {
    if (!appt.selectedOption) continue;
    const askAt = appt.selectedOption.scheduledAt.getTime() + RULES.followUpAfterMinutes * 60_000;
    if (now.getTime() < askAt) continue;
    const created = await prisma.followUp.createMany({ data: [{ appointmentId: appt.id, followUpStatus: "QUESTION_SENT", questionSentAt: now }] }).catch(() => ({ count: 0 }));
    if (!created.count) continue;
    const full = await getRequest({ id: appt.visitRequestId });
    if (full) await toRep(full.mr, { text: MSG.followUpQuestion(apptView(full)), buttons: followUpButtons(full.ref) }, full.ref);
    counts.followUpAsks++;
  }

  const stale = await prisma.visitRequest.findMany({
    where: { requestStatus: "DRAFT", updatedAt: { lt: new Date(now.getTime() - RULES.draftExpiryHours * HOUR) } },
    include: requestInclude,
  });
  for (const req of stale) {
    await abandonDraft(req, "SYSTEM", `Untouched for ${RULES.draftExpiryHours}h`);
    counts.draftsClosed++;
  }

  counts.idleClosed = await closeIdleConversations();
  return counts;
}
