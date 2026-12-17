import type { Staff } from "@prisma/client";
import { prisma } from "../db";
import { MSG } from "../messages";
import { toStaff } from "../notify";
import {
  RequestError,
  addAppointmentOption,
  approveSelection,
  currentOptionRound,
  decideReschedule,
  getRequest,
  rejectSelection,
  sendOptionsToMR,
} from "../services/visit";
import { fmtSlot, istDate, parseDayInput, parseTimeInput } from "../time";
import type { InboundMessage } from "../whatsapp";
import { clearState, getState, setState, type ChatStateValue } from "./state";

/**
 * Purchase Coordinator side: curate appointment options for a request and
 * send them to the MR (a guided chat wizard — the WhatsApp equivalent of the
 * dashboard's /requests appointment-options panel), approve/reject the MR's
 * selection, and approve/reject reschedule requests. Only actions and
 * commands get a reply; other chat is just logged.
 */

const REF = /\b(REQ-\d{4}-\d+)\b/i;
const OPTION_ALLOWED_STATUSES = ["SUBMITTED", "ESCALATED", "OPTIONS_SENT"];

/** Does this message look like a staff command (for numbers that are also MRs)? */
export async function isStaffCommand(staff: Staff, msg: InboundMessage) {
  const t = msg.body.trim().toLowerCase();
  if (msg.replyId?.startsWith("pc:")) return true;
  if (/^(approve|reject)\b/.test(t) || /^options\s+req-\d{4}-\d+/i.test(t)) return true;
  if (t === "pending" || t === "help") return true;
  const state = await getState(staff.phone);
  return Boolean(state?.step.startsWith("PC_"));
}

export async function handleStaff(staff: Staff, msg: InboundMessage) {
  await prisma.staffMessage.create({
    data: {
      staffId: staff.id,
      phone: staff.phone,
      direction: "IN",
      actor: staff.role,
      type: msg.type,
      body: msg.body,
      requestRef: msg.body.match(REF)?.[1]?.toUpperCase() ?? msg.replyId?.match(REF)?.[1] ?? null,
      waMessageId: msg.id,
      metadata: JSON.stringify(msg.raw),
      createdAt: msg.timestamp,
    },
  });
  return coordinator(staff, msg);
}

async function coordinator(staff: Staff, msg: InboundMessage) {
  const t = msg.body.trim();
  const by = { actor: "COORDINATOR" as const, name: staff.name };

  // Appointment-option wizard buttons (carry their own ref)
  const confirmBtn = msg.replyId?.match(/^pc:confirm:(.+)$/);
  if (confirmBtn) return startConfirmWizard(staff, confirmBtn[1].toUpperCase());
  const addOptionsBtn = msg.replyId?.match(/^pc:addoptions:(.+)$/);
  if (addOptionsBtn) return startOptionWizard(staff, addOptionsBtn[1].toUpperCase());
  const addMoreBtn = msg.replyId?.match(/^pc:addmore:(.+)$/);
  if (addMoreBtn) return startOptionWizard(staff, addMoreBtn[1].toUpperCase());
  const sendOptionsBtn = msg.replyId?.match(/^pc:sendoptions:(.+)$/);
  if (sendOptionsBtn) return finishSendOptions(staff, sendOptionsBtn[1].toUpperCase());
  const modifyConfirmBtn = msg.replyId?.match(/^pc:modifyconfirm:([^:]+):([^:]+):([^:]+)$/);
  if (modifyConfirmBtn) return startModifyConfirm(staff, modifyConfirmBtn[1].toUpperCase(), modifyConfirmBtn[2], modifyConfirmBtn[3]);
  const modifyDeclineBtn = msg.replyId?.match(/^pc:modifydecline:(.+)$/);
  if (modifyDeclineBtn) return finishSendOptions(staff, modifyDeclineBtn[1].toUpperCase());

  // Mid-wizard free text takes priority over keyword commands (but never over a button tap)
  const state = await getState(staff.phone);
  if (!msg.replyId && state?.ref && state.step.startsWith("PC_")) {
    if (/^(cancel|stop)$/i.test(t)) {
      await clearState(staff.phone);
      return toStaff(staff, MSG.pcOptionCancelled, state.ref);
    }
    if (state.step === "PC_ASK_DOCTOR") return onPCDoctor(staff, state, t);
    if (state.step === "PC_ASK_DATE") return onPCDate(staff, state, t);
    if (state.step === "PC_ASK_TIME") return onPCTime(staff, state, t);
    if (state.step === "PC_ASK_LOCATION") return onPCLocation(staff, state, t);
    if (state.step === "PC_ASK_INSTRUCTIONS") return onPCInstructions(staff, state, t);
    if (state.step === "PC_ASK_MODIFY_TIME") return onPCModifyTime(staff, state, t);
  }

  const selectionBtn = msg.replyId?.match(/^pc:(approve|approve_reject):(.+)$/);
  const reschedBtn = msg.replyId?.match(/^pc:(resched|resched_reject):(.+)$/);
  const typed = t.match(/^(approve|reject)\s+(REQ-\d{4}-\d+)/i);

  if (selectionBtn || typed) {
    const ref = (selectionBtn ? selectionBtn[2] : typed![2]).toUpperCase();
    const approve = selectionBtn ? selectionBtn[1] === "approve" : typed![1].toLowerCase() === "approve";
    const result = approve ? await approveSelection(ref, by) : await rejectSelection(ref, by);
    const reply = result.ok ? MSG.pcDecisionDone(ref, result.req.requestStatus) : result.error;
    return toStaff(staff, reply, ref);
  }
  if (reschedBtn) {
    const ref = reschedBtn[2].toUpperCase();
    const result = await decideReschedule(ref, reschedBtn[1] === "resched", by);
    const reply = result.ok ? MSG.pcRescheduleDecisionDone(ref, reschedBtn[1] === "resched") : result.error;
    return toStaff(staff, reply, ref);
  }

  const optionsTyped = t.match(/^options\s+(REQ-\d{4}-\d+)/i);
  if (optionsTyped) return startOptionWizard(staff, optionsTyped[1].toUpperCase());

  const command = t.toLowerCase();
  if (command === "help") return toStaff(staff, MSG.pcHelp);
  // Anything else ("hi", "ok", "thanks") is logged without a reply
  if (command !== "pending") return;

  const pending = await prisma.visitRequest.findMany({
    where: { requestStatus: { in: ["SUBMITTED", "ESCALATED", "AWAITING_PC_APPROVAL"] } },
    include: { mr: true },
    orderBy: { submittedAt: "asc" },
    take: 5,
  });
  if (!pending.length) return toStaff(staff, MSG.pcNonePending);
  for (const r of pending) {
    const name = r.mr.name ?? `+${r.mr.phone}`;
    if (r.requestStatus === "AWAITING_PC_APPROVAL") {
      await toStaff(staff, {
        text: `${r.ref}: ${name} — awaiting your approval of the MR's selection.`,
        buttons: [
          { id: `pc:approve:${r.ref}`, title: "Approve" },
          { id: `pc:approve_reject:${r.ref}`, title: "Reject" },
        ],
      }, r.ref);
    } else {
      await toStaff(staff, {
        text: `${r.ref}: ${name} — awaiting appointment options.`,
        buttons: [{ id: `pc:addoptions:${r.ref}`, title: "Add options" }],
      }, r.ref);
    }
  }
}

// ---------- appointment-option wizard ----------

async function startOptionWizard(staff: Staff, ref: string) {
  const req = await getRequest({ ref });
  if (!req) return toStaff(staff, MSG.pcOptionBadRef);
  if (!OPTION_ALLOWED_STATUSES.includes(req.requestStatus)) {
    return toStaff(staff, MSG.pcOptionNoActiveRequest(ref), ref);
  }
  await setState(staff.phone, { step: "PC_ASK_DOCTOR", ref, pcFlow: "addmore" });
  return toStaff(staff, MSG.pcOptionStart(req), ref);
}

/**
 * "Confirm Appointment" fast path (spec section 4, PC Action 1): the MR
 * already named a doctor, so skip straight to date/time/location and
 * auto-send to the MR once instructions are in — no "add another / send"
 * gate, since there's only ever one doctor in this path.
 */
async function startConfirmWizard(staff: Staff, ref: string) {
  const req = await getRequest({ ref });
  if (!req) return toStaff(staff, MSG.pcOptionBadRef);
  if (!OPTION_ALLOWED_STATUSES.includes(req.requestStatus)) {
    return toStaff(staff, MSG.pcOptionNoActiveRequest(ref), ref);
  }
  const doctorName = req.doctorPreferenceName;
  if (!doctorName) return startOptionWizard(staff, ref);
  await setState(staff.phone, { step: "PC_ASK_DATE", ref, pcDoctorName: doctorName, pcFlow: "confirm" });
  return toStaff(staff, MSG.pcConfirmIntro(doctorName), ref);
}

async function onPCDoctor(staff: Staff, state: ChatStateValue, text: string) {
  const name = text.trim().slice(0, 120);
  if (name.length < 2) return toStaff(staff, MSG.pcOptionAskDoctor, state.ref);
  await setState(staff.phone, { ...state, step: "PC_ASK_DATE", pcDoctorName: name });
  return toStaff(staff, MSG.pcOptionAskDate, state.ref);
}

async function onPCDate(staff: Staff, state: ChatStateValue, text: string) {
  const day = parseDayInput(text);
  if (!day) return toStaff(staff, MSG.pcOptionBadDate, state.ref);
  await setState(staff.phone, { ...state, step: "PC_ASK_TIME", pcDate: day });
  return toStaff(staff, MSG.pcOptionAskTime, state.ref);
}

async function onPCTime(staff: Staff, state: ChatStateValue, text: string) {
  const time = parseTimeInput(text);
  if (!time) return toStaff(staff, MSG.pcOptionBadTime, state.ref);
  await setState(staff.phone, { ...state, step: "PC_ASK_LOCATION", pcTime: `${time.h}:${time.m}` });
  return toStaff(staff, MSG.pcOptionAskLocation, state.ref);
}

async function onPCLocation(staff: Staff, state: ChatStateValue, text: string) {
  const skip = /^skip$/i.test(text.trim());
  await setState(staff.phone, { ...state, step: "PC_ASK_INSTRUCTIONS", pcLocation: skip ? undefined : text.trim().slice(0, 200) });
  return toStaff(staff, MSG.pcOptionAskInstructions, state.ref);
}

async function onPCInstructions(staff: Staff, state: ChatStateValue, text: string) {
  const ref = state.ref!;
  const req = await getRequest({ ref });
  if (!req || !OPTION_ALLOWED_STATUSES.includes(req.requestStatus)) {
    await clearState(staff.phone);
    return toStaff(staff, MSG.pcOptionNoActiveRequest(ref), ref);
  }
  const instructions = /^skip$/i.test(text.trim()) ? null : text.trim().slice(0, 500);
  const [h, m] = state.pcTime!.split(":").map(Number);
  const [y, mo, d] = state.pcDate!.split("-").map(Number);
  const scheduledAt = istDate(y, mo, d, h, m);
  const doctorName = state.pcDoctorName!;

  await addAppointmentOption(req.id, {
    doctorName,
    location: state.pcLocation ?? null,
    instructions,
    scheduledAt,
    rescheduleRequestId: currentOptionRound(req),
  }, staff.name);
  await clearState(staff.phone);

  if (state.pcFlow === "confirm") {
    try {
      await sendOptionsToMR(ref, { actor: "COORDINATOR", name: staff.name });
    } catch (e) {
      if (e instanceof RequestError) return toStaff(staff, e.message, ref);
      throw e;
    }
    return toStaff(staff, MSG.pcOptionSentAuto(doctorName), ref);
  }

  return toStaff(staff, {
    text: MSG.pcOptionAdded(doctorName, fmtSlot(scheduledAt), state.pcLocation ?? null),
    buttons: [
      { id: `pc:addmore:${ref}`, title: "Add More Doctor" },
      { id: `pc:sendoptions:${ref}`, title: "Send to MR" },
    ],
  }, ref);
}

/** PC accepts the MR's requested date for a proposed (not yet selected) option — just needs a time. */
async function startModifyConfirm(staff: Staff, ref: string, optionId: string, dayKey: string) {
  const req = await getRequest({ ref });
  const option = req?.options.find((o) => o.id === optionId);
  if (!req || req.requestStatus !== "OPTIONS_SENT" || !option) {
    return toStaff(staff, MSG.pcOptionNoActiveRequest(ref), ref);
  }
  await setState(staff.phone, { step: "PC_ASK_MODIFY_TIME", ref, optionId, pcDate: dayKey });
  return toStaff(staff, MSG.pcOptionAskTime, ref);
}

async function onPCModifyTime(staff: Staff, state: ChatStateValue, text: string) {
  const time = parseTimeInput(text);
  if (!time) return toStaff(staff, MSG.pcOptionBadTime, state.ref);
  const ref = state.ref!;
  const req = await getRequest({ ref });
  const option = req?.options.find((o) => o.id === state.optionId);
  if (!req || req.requestStatus !== "OPTIONS_SENT" || !option) {
    await clearState(staff.phone);
    return toStaff(staff, MSG.pcOptionNoActiveRequest(ref), ref);
  }
  const [y, mo, d] = state.pcDate!.split("-").map(Number);
  const scheduledAt = istDate(y, mo, d, time.h, time.m);
  await clearState(staff.phone);

  await prisma.appointmentOption.update({
    where: { id: option.id },
    data: { scheduledAt, offeredAt: new Date(), offeredBy: staff.name, preApproved: true },
  });

  try {
    await sendOptionsToMR(ref, { actor: "COORDINATOR", name: staff.name });
  } catch (e) {
    if (e instanceof RequestError) return toStaff(staff, e.message, ref);
    throw e;
  }
  return toStaff(staff, MSG.pcOptionSentAuto(option.doctorName), ref);
}

async function finishSendOptions(staff: Staff, ref: string) {
  await clearState(staff.phone);
  try {
    await sendOptionsToMR(ref, { actor: "COORDINATOR", name: staff.name });
  } catch (e) {
    if (e instanceof RequestError) return toStaff(staff, e.message, ref);
    throw e;
  }
  return toStaff(staff, MSG.pcOptionsSentConfirm(ref), ref);
}
