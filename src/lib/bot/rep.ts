import type { Conversation, MR } from "@prisma/client";
import { prisma } from "../db";
import { ACTIVE_REQUEST_STATUSES, SPECIFIC_PERSON_NAME } from "../constants";
import { MSG, type AppointmentView } from "../messages";
import { ocrCard } from "../ocr";
import { toRep } from "../notify";
import { endConversation } from "../services/conversation";
import { recordEvent } from "../services/events";
import { updateMR } from "../services/mr";
import {
  RequestError,
  abandonDraft,
  apptView,
  cancelAppointment,
  cancelDraftOrPending,
  closePostVisitFollowUp,
  getDraft,
  getRequest,
  recordFeedback,
  recordFollowUpAnswer,
  recordNotCompletedReason,
  requestReschedule,
  requestSlotModification,
  selectOption,
  startDraft,
  submitDraft,
  updateDraft,
  type FullRequest,
} from "../services/visit";
import { parseDayInput } from "../time";
import { saveVisitingCard } from "../uploads";
import { downloadMedia, type Button, type OutContent } from "../whatsapp";
import { clearState, getState, setState, type ChatStateValue, type ChatStep } from "./state";

/**
 * The rep side of the conversation: onboarding (name, email, visiting card +
 * OCR verification), booking (purpose → whom to meet → confirm), option
 * review / selection, reschedule / cancel reasons and the post-visit
 * question. Buttons carry their own context in the id (e.g.
 * rep:cancel:REQ-2026-0001), so an old button still does the right thing.
 */

export interface RepCtx {
  mr: MR;
  conv: Conversation;
  conversationStarted: boolean;
  now: Date;
}

export interface RepInput {
  text: string;
  norm: string;
  replyId?: string;
  type?: string;
  mediaId?: string;
}

const END_WORDS = new Set(["end", "bye", "stop", "exit", "done"]);
const MENU_WORDS = new Set(["menu", "hi", "hii", "hello", "hey", "start", "options", "back"]);
const BOOK_WORDS = new Set(["book", "book a visit", "new", "new visit", "visit", "appointment"]);
const STATUS_WORDS = new Set(["status", "my visit", "my visits", "visits"]);
const CANCEL_WORDS = new Set(["cancel", "cancel visit"]);
const RESCHEDULE_WORDS = new Set(["reschedule", "resched"]);
const HELP_WORDS = new Set(["help", "?"]);
const YES = new Set(["yes", "y", "yeah", "yep", "ok", "okay", "submit", "confirm", "1"]);
const NO = new Set(["no", "n", "nope"]);

const BOOK_BUTTON: Button = { id: "rep:menu:book", title: "Book a Visit" };
const MENU_BUTTONS: Button[] = [BOOK_BUTTON, { id: "rep:menu:help", title: "Help" }];
const menu = (text: string = MSG.menu): OutContent => ({ text, buttons: MENU_BUTTONS });

const say = (ctx: RepCtx, content: OutContent, ref?: string) => toRep(ctx.mr, content, ref);

export async function handleRep(ctx: RepCtx, input: RepInput) {
  const state = await getState(ctx.mr.phone);

  if (input.replyId?.startsWith("rep:")) return onButton(ctx, input.replyId);
  if (END_WORDS.has(input.norm)) return endChat(ctx);

  if (state?.step === "ASK_NAME") return onName(ctx, input);
  if (state?.step === "ASK_EMAIL") return onEmail(ctx, input);
  if (state?.step === "ASK_VISITING_CARD") return onVisitingCard(ctx, input);
  if (state?.step === "AWAIT_CARD_CONFIRM") return onCardConfirmText(ctx, input);
  if (state?.step === "AWAIT_FIELD_EDIT_CHOICE") return showFieldEditList(ctx, state, "Please tap one of the options above.");
  if (state?.step === "ASK_FIELD_NAME") return onFieldValueText(ctx, input, state, "name");
  if (state?.step === "ASK_FIELD_EMAIL") return onFieldValueText(ctx, input, state, "email");
  if (state?.step === "ASK_FIELD_COMPANY") return onFieldValueText(ctx, input, state, "company");
  if (state?.step === "ASK_FIELD_ADDRESS") return onFieldValueText(ctx, input, state, "address");

  if (HELP_WORDS.has(input.norm)) return say(ctx, menu(MSG.help));
  if (BOOK_WORDS.has(input.norm)) return startBooking(ctx);
  if (CANCEL_WORDS.has(input.norm)) return keywordCancel(ctx);
  if (RESCHEDULE_WORDS.has(input.norm)) return keywordReschedule(ctx);
  if (STATUS_WORDS.has(input.norm)) return keywordStatus(ctx);
  if (MENU_WORDS.has(input.norm)) return greet(ctx);

  if (state?.step === "INTAKE" && state.ref) return onIntakeText(ctx, input, state.ref);
  if (state?.step === "ASK_DOCTOR_NAME" && state.ref) return onDoctorNameText(ctx, input, state.ref);
  if (state?.step === "ASK_CANCEL_REASON" && state.ref) return onCancelReasonText(ctx, input, state.ref);
  if (state?.step === "ASK_RESCHEDULE_REASON" && state.ref) return onRescheduleReasonText(ctx, input, state.ref);
  if (state?.step === "ASK_MODIFY_SLOT" && state.ref && state.optionId) return onModifySlotText(ctx, input, state.ref, state.optionId);
  if (state?.step === "ASK_FEEDBACK" && state.ref) return onFeedbackText(ctx, input, state.ref);
  if (state?.step === "ASK_NOT_COMPLETED_REASON" && state.ref) return onNotCompletedReasonText(ctx, input, state.ref);

  // A typed yes/no answers the post-visit question
  if (YES.has(input.norm) || NO.has(input.norm)) {
    const awaiting = await prisma.appointment.findFirst({
      where: { visitRequest: { mrId: ctx.mr.id }, followUp: { followUpStatus: "QUESTION_SENT" } },
      include: { visitRequest: true },
    });
    if (awaiting) {
      const met = YES.has(input.norm);
      await recordFollowUpAnswer(awaiting.visitRequest.ref, met, ctx.now);
      await setState(ctx.mr.phone, { step: met ? "ASK_FEEDBACK" : "ASK_NOT_COMPLETED_REASON", ref: awaiting.visitRequest.ref });
      return;
    }
  }

  if (ctx.conversationStarted) return greet(ctx);
  return say(ctx, menu(`${MSG.didntGet} ${MSG.menu}`));
}

// ---------- onboarding ----------

async function greet(ctx: RepCtx) {
  if (!ctx.mr.name) {
    await setState(ctx.mr.phone, { step: "ASK_NAME" });
    return say(ctx, MSG.greetingNew);
  }
  if (!ctx.mr.email) {
    await setState(ctx.mr.phone, { step: "ASK_EMAIL" });
    return say(ctx, `${MSG.greeting(ctx.mr.name)} ${MSG.askEmail}`);
  }
  if (!ctx.mr.company) {
    await setState(ctx.mr.phone, { step: "ASK_VISITING_CARD" });
    return say(ctx, MSG.askVisitingCard);
  }

  const draft = await getDraft(ctx.mr.id);
  if (draft) {
    await setState(ctx.mr.phone, { step: "INTAKE", ref: draft.ref });
    return askNext(ctx, draft, MSG.visitStatusDraft);
  }

  const active = await prisma.visitRequest.findFirst({
    where: { mrId: ctx.mr.id, requestStatus: { in: [...ACTIVE_REQUEST_STATUSES] } },
    orderBy: { createdAt: "desc" },
  });
  if (active) await showActiveStatus(ctx, active.ref);
  return say(ctx, menu(`${MSG.greeting(ctx.mr.name)}\n\n${MSG.menu}`));
}

const cleanName = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 120);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function onName(ctx: RepCtx, input: RepInput) {
  const name = cleanName(input.text);
  if (name.length < 2 || !/\p{L}/u.test(name)) return say(ctx, MSG.invalidName);
  ctx.mr = await updateMR(ctx.mr.id, { name }, "REP");
  return afterOnboardingStep(ctx);
}

async function onEmail(ctx: RepCtx, input: RepInput) {
  const email = input.text.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return say(ctx, MSG.invalidEmail);
  ctx.mr = await updateMR(ctx.mr.id, { email }, "REP");
  return afterOnboardingStep(ctx);
}

/** Ask the next missing onboarding field, or finish onboarding. */
async function afterOnboardingStep(ctx: RepCtx) {
  if (!ctx.mr.email) {
    await setState(ctx.mr.phone, { step: "ASK_EMAIL" });
    return say(ctx, MSG.askEmail);
  }
  if (!ctx.mr.company) {
    await setState(ctx.mr.phone, { step: "ASK_VISITING_CARD" });
    return say(ctx, MSG.askVisitingCard);
  }
  await clearState(ctx.mr.phone);
  return say(ctx, { text: MSG.verifiedIntro, buttons: [BOOK_BUTTON] });
}

// ---------- visiting card (OCR) + verification ----------

function askCardRetryOrManual(ctx: RepCtx) {
  return say(ctx, {
    text: MSG.cardUnclear,
    buttons: [
      { id: "rep:card:retry", title: "Upload Again" },
      { id: "rep:card:editmenu", title: "Enter Manually" },
    ],
  });
}

/** Show Name/Email/Company/Address for review — staged (from OCR or manual edit) if set, else whatever MR already has. */
function showCardVerify(ctx: RepCtx, state: Pick<ChatStateValue, "stagedEmail" | "stagedCompany" | "stagedAddress">) {
  return say(ctx, {
    text: MSG.cardVerify({
      name: ctx.mr.name,
      email: state.stagedEmail ?? ctx.mr.email ?? null,
      company: state.stagedCompany ?? ctx.mr.company ?? null,
      address: state.stagedAddress ?? ctx.mr.companyAddress ?? null,
    }),
    buttons: [
      { id: "rep:card:confirm", title: "Yes, It's Correct" },
      { id: "rep:card:editmenu", title: "Enter Manually" },
      { id: "rep:card:retry", title: "Upload Again" },
    ],
  });
}

async function onVisitingCard(ctx: RepCtx, input: RepInput) {
  if (input.type !== "IMAGE" || !input.mediaId) return askCardRetryOrManual(ctx);

  try {
    const buffer = await downloadMedia(input.mediaId);
    const { rawText, fields } = await ocrCard(buffer);
    if (!fields.company && !fields.address && !fields.division && !fields.altContactEmail && !fields.altContactPhone) {
      return askCardRetryOrManual(ctx);
    }

    const imageUrl = await saveVisitingCard(ctx.mr.id, buffer);
    await prisma.visitingCard.create({
      data: {
        mrId: ctx.mr.id,
        imageUrl,
        rawText,
        extractedCompany: fields.company,
        extractedAddress: fields.address,
        extractedDivision: fields.division,
        extractedAltPhone: fields.altContactPhone,
        extractedAltEmail: fields.altContactEmail,
        extractedOther: fields.other,
        extractionStatus: fields.confident ? "AUTO_ACCEPTED" : "NEEDS_REVIEW",
      },
    });
    await recordEvent({ eventType: "CARD_SUBMITTED", actor: "REP", mrId: ctx.mr.id, note: fields.confident ? "Auto-accepted" : "Needs review" });

    const state: ChatStateValue = {
      step: "AWAIT_CARD_CONFIRM",
      stagedEmail: fields.altContactEmail,
      stagedCompany: fields.company,
      stagedAddress: fields.address,
    };
    await setState(ctx.mr.phone, state);
    return showCardVerify(ctx, state);
  } catch (err) {
    console.warn("[rep] visiting card OCR failed:", (err as Error).message);
    return askCardRetryOrManual(ctx);
  }
}

async function onCardConfirmText(ctx: RepCtx, input: RepInput) {
  if (YES.has(input.norm)) return onButton(ctx, "rep:card:confirm");
  if (NO.has(input.norm) || input.norm === "retry") return onButton(ctx, "rep:card:retry");
  return say(ctx, "Please tap one of the buttons above, or type YES to confirm.");
}

// ---------- generic "Enter Manually" field-edit loop ----------

const EDITABLE_FIELDS = ["name", "email", "company", "address"] as const;
type EditableField = (typeof EDITABLE_FIELDS)[number];
const FIELD_STEP: Record<EditableField, ChatStep> = {
  name: "ASK_FIELD_NAME",
  email: "ASK_FIELD_EMAIL",
  company: "ASK_FIELD_COMPANY",
  address: "ASK_FIELD_ADDRESS",
};
const FIELD_TITLE: Record<EditableField, string> = { name: "Name", email: "Email", company: "Company Name", address: "Address" };

async function showFieldEditList(ctx: RepCtx, state: ChatStateValue, prefix = "") {
  await setState(ctx.mr.phone, { ...state, step: "AWAIT_FIELD_EDIT_CHOICE" });
  const p = prefix ? `${prefix}\n\n` : "";
  return say(ctx, {
    text: p + MSG.fieldEditIntro,
    list: {
      button: "Select a field",
      rows: [
        ...EDITABLE_FIELDS.map((f) => ({ id: `rep:editfield:${f}`, title: FIELD_TITLE[f] })),
        { id: "rep:editfield:done", title: "Done, show details" },
      ],
    },
  });
}

async function onFieldEditChoice(ctx: RepCtx, field: string) {
  const state = (await getState(ctx.mr.phone)) ?? { step: "AWAIT_FIELD_EDIT_CHOICE" as const };
  if (field === "done") return showCardVerify(ctx, state);
  if (!EDITABLE_FIELDS.includes(field as EditableField)) return showFieldEditList(ctx, state);
  const f = field as EditableField;
  await setState(ctx.mr.phone, { ...state, step: FIELD_STEP[f] });
  return say(ctx, MSG.askUpdatedField[f]);
}

async function onFieldValueText(ctx: RepCtx, input: RepInput, state: ChatStateValue, field: EditableField) {
  const text = input.text.trim();
  if (field === "name") {
    const name = cleanName(text);
    if (name.length < 2 || !/\p{L}/u.test(name)) return say(ctx, MSG.invalidName);
    ctx.mr = await updateMR(ctx.mr.id, { name }, "REP");
  } else if (field === "email") {
    const email = text.toLowerCase();
    if (!EMAIL_RE.test(email)) return say(ctx, MSG.invalidEmail);
    state.stagedEmail = email;
  } else if (field === "company") {
    if (text.length < 2) return say(ctx, MSG.askUpdatedField.company);
    state.stagedCompany = text.slice(0, 200);
  } else {
    if (text.length < 2) return say(ctx, MSG.askUpdatedField.address);
    state.stagedAddress = text.slice(0, 300);
  }
  return showFieldEditList(ctx, state, "Updated.");
}

// ---------- booking: purpose + whom to meet ----------

async function startBooking(ctx: RepCtx) {
  if (!ctx.mr.name) {
    await setState(ctx.mr.phone, { step: "ASK_NAME" });
    return say(ctx, MSG.greetingNew);
  }
  if (!ctx.mr.email) {
    await setState(ctx.mr.phone, { step: "ASK_EMAIL" });
    return say(ctx, MSG.askEmail);
  }
  if (!ctx.mr.company) {
    await setState(ctx.mr.phone, { step: "ASK_VISITING_CARD" });
    return say(ctx, MSG.askVisitingCard);
  }

  const existingDraft = await getDraft(ctx.mr.id);
  if (existingDraft) {
    await setState(ctx.mr.phone, { step: "INTAKE", ref: existingDraft.ref });
    return askNext(ctx, existingDraft);
  }
  const active = await prisma.visitRequest.findFirst({
    where: { mrId: ctx.mr.id, requestStatus: { in: [...ACTIVE_REQUEST_STATUSES] } },
    orderBy: { createdAt: "desc" },
  });
  if (active) return showActiveStatus(ctx, active.ref);

  const draft = await startDraft(ctx.mr, ctx.conv.id);
  await setState(ctx.mr.phone, { step: "INTAKE", ref: draft.ref });
  return askNext(ctx, draft);
}

/** Ask for whatever the draft is still missing, or for confirmation. */
async function askNext(ctx: RepCtx, draft: FullRequest, prefix = ""): Promise<unknown> {
  const p = prefix ? `${prefix}\n\n` : "";
  if (!draft.purpose) {
    return say(ctx, p + MSG.askPurpose, draft.ref);
  }
  if (!draft.requestedPersonType) {
    return say(ctx, {
      text: p + MSG.askWhomToMeet,
      buttons: [
        { id: "rep:whom:doctor", title: "Doctor" },
        { id: "rep:whom:specific", title: "Specific Person" },
      ],
    }, draft.ref);
  }
  if (draft.requestedPersonType === "DOCTOR" && !draft.doctorPreferenceMode) {
    return say(ctx, {
      text: p + MSG.askDoctorHow,
      buttons: [
        { id: "rep:pref:named", title: "Name a Doctor" },
        { id: "rep:pref:any", title: "Ask for Doctors" },
      ],
    }, draft.ref);
  }
  return say(ctx, {
    text: p + MSG.confirm(draft),
    buttons: [
      { id: "rep:confirm:submit", title: "Submit" },
      { id: "rep:confirm:change", title: "Change" },
      { id: "rep:confirm:cancel", title: "Cancel" },
    ],
  }, draft.ref);
}

async function onIntakeText(ctx: RepCtx, input: RepInput, ref: string) {
  const draft = await getRequest({ ref });
  if (!draft || draft.requestStatus !== "DRAFT" || draft.mrId !== ctx.mr.id) {
    await clearState(ctx.mr.phone);
    return say(ctx, menu(`${MSG.didntGet} ${MSG.menu}`));
  }
  if (input.norm === "cancel") return discardDraft(ctx, draft);

  if (!draft.purpose) {
    const purpose = input.text.trim().slice(0, 500);
    if (purpose.length < 3) return askNext(ctx, draft, "Please describe the purpose in a few words.");
    return askNext(ctx, await updateDraft(draft.id, { purpose }));
  }
  if (!draft.requestedPersonType || (draft.requestedPersonType === "DOCTOR" && !draft.doctorPreferenceMode)) {
    return askNext(ctx, draft, MSG.didntGet);
  }
  if (YES.has(input.norm)) return submit(ctx, draft);
  if (input.norm === "change") return changeDraft(ctx, draft);
  return askNext(ctx, draft, "Please tap Submit, Change or Cancel.");
}

async function onDoctorNameText(ctx: RepCtx, input: RepInput, ref: string) {
  const draft = await getRequest({ ref });
  if (!draft || draft.requestStatus !== "DRAFT" || draft.mrId !== ctx.mr.id) {
    await clearState(ctx.mr.phone);
    return say(ctx, menu(`${MSG.didntGet} ${MSG.menu}`));
  }
  const name = input.text.trim().slice(0, 120);
  if (name.length < 2) return say(ctx, MSG.askDoctorName, ref);
  await setState(ctx.mr.phone, { step: "INTAKE", ref });
  return askNext(ctx, await updateDraft(draft.id, { doctorPreferenceMode: "NAMED", doctorPreferenceName: name }));
}

async function submit(ctx: RepCtx, draft: FullRequest) {
  await submitDraft(draft, ctx.now);
  await clearState(ctx.mr.phone);
}

async function changeDraft(ctx: RepCtx, draft: FullRequest) {
  const reset = await updateDraft(draft.id, { purpose: null, requestedPersonType: null, doctorPreferenceMode: null, doctorPreferenceName: null });
  await setState(ctx.mr.phone, { step: "INTAKE", ref: draft.ref });
  return askNext(ctx, reset);
}

async function discardDraft(ctx: RepCtx, draft: FullRequest) {
  await abandonDraft(draft, "REP", "Cancelled by rep before submitting");
  await clearState(ctx.mr.phone);
  return say(ctx, menu(`${MSG.draftCancelled} ${MSG.menu}`), draft.ref);
}

// ---------- status / keyword shortcuts ----------

async function ownRequest(ctx: RepCtx, ref: string) {
  const req = await getRequest({ ref });
  return req && req.mrId === ctx.mr.id ? req : null;
}

async function showActiveStatus(ctx: RepCtx, ref: string) {
  const req = await getRequest({ ref });
  if (!req) return;
  const back = { id: "rep:back", title: "Menu" };
  if (req.requestStatus === "SUBMITTED" || req.requestStatus === "ESCALATED") {
    return say(ctx, { text: MSG.visitStatusSubmitted(req), buttons: [{ id: `rep:withdraw:${ref}`, title: "Withdraw" }, back] }, ref);
  }
  if (req.requestStatus === "OPTIONS_SENT") {
    return say(ctx, { text: MSG.visitStatusOptionsSent(req), buttons: [{ id: `rep:withdraw:${ref}`, title: "Withdraw" }, back] }, ref);
  }
  if (req.requestStatus === "AWAITING_PC_APPROVAL") {
    return say(ctx, { text: MSG.visitStatusAwaitingApproval(req), buttons: [back] }, ref);
  }
  if (req.requestStatus === "CONFIRMED" && req.appointment?.appointmentStatus === "CONFIRMED") {
    const upcoming = !req.appointment.selectedOption || req.appointment.selectedOption.scheduledAt > ctx.now;
    const view = apptView(req);
    if (upcoming) {
      return say(ctx, {
        text: MSG.confirmed(view),
        buttons: [{ id: `rep:resched:${ref}`, title: "Reschedule Visit" }, { id: `rep:cancel:${ref}`, title: "Cancel Visit" }, back],
      }, ref);
    }
    return say(ctx, { text: MSG.confirmed(view), buttons: [back] }, ref);
  }
  if (req.requestStatus === "CONFIRMED" && req.appointment?.appointmentStatus === "RESCHEDULE_REQUESTED") {
    return say(ctx, { text: MSG.rescheduleAlreadyPending, buttons: [back] }, ref);
  }
}

async function keywordStatus(ctx: RepCtx) {
  const active = await prisma.visitRequest.findFirst({
    where: { mrId: ctx.mr.id, requestStatus: { in: [...ACTIVE_REQUEST_STATUSES] } },
    orderBy: { createdAt: "desc" },
  });
  if (!active) return say(ctx, menu(MSG.noVisits));
  return showActiveStatus(ctx, active.ref);
}

async function keywordCancel(ctx: RepCtx) {
  const active = await prisma.visitRequest.findFirst({ where: { mrId: ctx.mr.id, requestStatus: "CONFIRMED" } });
  if (!active) return say(ctx, menu(MSG.noVisits));
  return onButton(ctx, `rep:cancel:${active.ref}`);
}

async function keywordReschedule(ctx: RepCtx) {
  const active = await prisma.visitRequest.findFirst({ where: { mrId: ctx.mr.id, requestStatus: "CONFIRMED" } });
  if (!active) return say(ctx, menu(MSG.noVisits));
  return onButton(ctx, `rep:resched:${active.ref}`);
}

// ---------- cancel / reschedule reasons ----------

async function onCancelReasonText(ctx: RepCtx, input: RepInput, ref: string) {
  const req = await ownRequest(ctx, ref);
  if (!req) {
    await clearState(ctx.mr.phone);
    return say(ctx, menu());
  }
  const reason = input.text.trim().slice(0, 1000);
  if (reason.length < 2) return say(ctx, MSG.askCancelReason, ref);
  await clearState(ctx.mr.phone);
  try {
    await cancelAppointment(ref, "REP", reason, ctx.now);
  } catch (e) {
    if (!(e instanceof RequestError)) throw e;
    return say(ctx, menu(e.message), ref);
  }
}

async function onRescheduleReasonText(ctx: RepCtx, input: RepInput, ref: string) {
  const req = await ownRequest(ctx, ref);
  if (!req) {
    await clearState(ctx.mr.phone);
    return say(ctx, menu());
  }
  const reason = input.text.trim().slice(0, 1000);
  if (reason.length < 2) return say(ctx, MSG.askRescheduleReason, ref);
  await clearState(ctx.mr.phone);
  try {
    await requestReschedule(ref, reason, ctx.now);
  } catch (e) {
    if (!(e instanceof RequestError)) throw e;
    return say(ctx, menu(e.message), ref);
  }
}

async function onModifySlotText(ctx: RepCtx, input: RepInput, ref: string, optionId: string) {
  const req = await ownRequest(ctx, ref);
  if (!req || req.requestStatus !== "OPTIONS_SENT") {
    await clearState(ctx.mr.phone);
    return say(ctx, menu());
  }
  const day = parseDayInput(input.text);
  if (!day) return say(ctx, MSG.modifyDateBad, ref);
  await clearState(ctx.mr.phone);
  try {
    await requestSlotModification(ref, optionId, day);
  } catch (e) {
    if (!(e instanceof RequestError)) throw e;
    return say(ctx, menu(e.message), ref);
  }
}

// ---------- post-visit follow-up ----------

async function onFeedbackText(ctx: RepCtx, input: RepInput, ref: string) {
  const req = await ownRequest(ctx, ref);
  if (!req) {
    await clearState(ctx.mr.phone);
    return say(ctx, menu());
  }
  const text = input.text.trim().slice(0, 2000);
  if (text.length < 2) return say(ctx, MSG.askFeedback, ref);
  await clearState(ctx.mr.phone);
  await recordFeedback(ref, text);
}

async function onNotCompletedReasonText(ctx: RepCtx, input: RepInput, ref: string) {
  const req = await ownRequest(ctx, ref);
  if (!req) {
    await clearState(ctx.mr.phone);
    return say(ctx, menu());
  }
  const text = input.text.trim().slice(0, 2000);
  if (text.length < 2) return say(ctx, MSG.askNotCompletedReason, ref);
  await clearState(ctx.mr.phone);
  await recordNotCompletedReason(ref, text);
}

// ---------- buttons ----------

async function draftOrStart(ctx: RepCtx) {
  const draft = await getDraft(ctx.mr.id);
  if (draft) await setState(ctx.mr.phone, { step: "INTAKE", ref: draft.ref });
  return draft;
}

async function onButton(ctx: RepCtx, id: string) {
  const [, kind, a, b] = id.split(":");

  switch (kind) {
    case "menu":
      if (a === "book") return startBooking(ctx);
      return say(ctx, menu(MSG.help));
    case "back":
      await clearState(ctx.mr.phone);
      return say(ctx, menu());

    case "card": {
      if (a === "retry") {
        await setState(ctx.mr.phone, { step: "ASK_VISITING_CARD" });
        return say(ctx, MSG.askVisitingCard);
      }
      if (a === "editmenu") {
        const cardState = (await getState(ctx.mr.phone)) ?? { step: "AWAIT_CARD_CONFIRM" as const };
        return showFieldEditList(ctx, cardState);
      }
      // confirm
      const cardState = await getState(ctx.mr.phone);
      ctx.mr = await updateMR(ctx.mr.id, {
        email: cardState?.stagedEmail ?? ctx.mr.email,
        company: cardState?.stagedCompany ?? ctx.mr.company,
        companyAddress: cardState?.stagedAddress ?? ctx.mr.companyAddress,
      }, "REP");
      await clearState(ctx.mr.phone);
      return say(ctx, { text: MSG.verifiedIntro, buttons: [BOOK_BUTTON] });
    }

    case "editfield":
      return onFieldEditChoice(ctx, a);

    case "whom": {
      const draft = await draftOrStart(ctx);
      if (!draft) return startBooking(ctx);
      if (!draft.purpose) return askNext(ctx, draft);
      if (a === "doctor") return askNext(ctx, await updateDraft(draft.id, { requestedPersonType: "DOCTOR" }));
      if (a === "specific") {
        return say(ctx, {
          text: MSG.specificPersonIntro,
          list: { button: "Select", rows: [{ id: "rep:whom:shalu", title: SPECIFIC_PERSON_NAME }] },
        }, draft.ref);
      }
      if (a === "shalu") {
        return askNext(ctx, await updateDraft(draft.id, {
          requestedPersonType: "SPECIFIC_PERSON",
          doctorPreferenceMode: "NAMED",
          doctorPreferenceName: SPECIFIC_PERSON_NAME,
        }));
      }
      return askNext(ctx, draft);
    }

    case "pref": {
      const draft = await draftOrStart(ctx);
      if (!draft) return startBooking(ctx);
      if (!draft.purpose || draft.requestedPersonType !== "DOCTOR") return askNext(ctx, draft);
      if (a === "named") {
        await setState(ctx.mr.phone, { step: "ASK_DOCTOR_NAME", ref: draft.ref });
        return say(ctx, MSG.askDoctorName, draft.ref);
      }
      return askNext(ctx, await updateDraft(draft.id, { doctorPreferenceMode: "ANY", doctorPreferenceName: null }));
    }
    case "confirm": {
      const draft = await draftOrStart(ctx);
      if (!draft) return say(ctx, menu(`That request is no longer open. ${MSG.menu}`));
      if (a === "cancel") return discardDraft(ctx, draft);
      if (a === "change") return changeDraft(ctx, draft);
      if (!draft.purpose || !draft.requestedPersonType || (draft.requestedPersonType === "DOCTOR" && !draft.doctorPreferenceMode)) {
        return askNext(ctx, draft);
      }
      return submit(ctx, draft);
    }

    case "viewoption": {
      const option = await prisma.appointmentOption.findUnique({ where: { id: a }, include: { visitRequest: { include: { mr: true } } } });
      if (!option || option.visitRequest.mrId !== ctx.mr.id || option.visitRequest.requestStatus !== "OPTIONS_SENT") {
        return say(ctx, menu());
      }
      const view: AppointmentView = {
        ref: option.visitRequest.ref,
        purpose: option.visitRequest.purpose,
        requestedPersonType: option.visitRequest.requestedPersonType,
        mr: option.visitRequest.mr,
        selectedOption: null,
      };
      return say(ctx, {
        text: MSG.optionReview(view, option),
        buttons: [
          { id: `rep:option:${option.id}`, title: "Confirm Visit" },
          ...(option.visitRequest.modifyUsed ? [] : [{ id: `rep:modify:${option.id}`, title: "Modify Visit Slot" }]),
          { id: `rep:declineoptions:${option.visitRequest.ref}`, title: "Cancel Visit" },
        ],
      }, option.visitRequest.ref);
    }
    case "option": {
      const option = await prisma.appointmentOption.findUnique({ where: { id: a }, include: { visitRequest: true } });
      if (!option || option.visitRequest.mrId !== ctx.mr.id) return say(ctx, menu());
      try {
        await selectOption(option.visitRequest.ref, a, ctx.now);
      } catch (e) {
        if (!(e instanceof RequestError)) throw e;
        return say(ctx, menu(e.message), option.visitRequest.ref);
      }
      return;
    }
    case "modify": {
      const option = await prisma.appointmentOption.findUnique({ where: { id: a }, include: { visitRequest: true } });
      if (
        !option ||
        option.visitRequest.mrId !== ctx.mr.id ||
        option.visitRequest.requestStatus !== "OPTIONS_SENT" ||
        option.visitRequest.modifyUsed
      ) {
        return say(ctx, menu());
      }
      await setState(ctx.mr.phone, { step: "ASK_MODIFY_SLOT", ref: option.visitRequest.ref, optionId: option.id });
      return say(ctx, MSG.askModifySlot, option.visitRequest.ref);
    }
    case "declineoptions": {
      const req = await ownRequest(ctx, a);
      if (!req) return say(ctx, menu());
      try {
        await cancelDraftOrPending(a, "REP", "Declined by MR");
      } catch (e) {
        if (!(e instanceof RequestError)) throw e;
        return say(ctx, menu(e.message), a);
      }
      return;
    }
    case "withdraw": {
      const req = await ownRequest(ctx, a);
      if (!req) return say(ctx, menu());
      try {
        await cancelDraftOrPending(a, "REP");
      } catch (e) {
        if (!(e instanceof RequestError)) throw e;
        return say(ctx, menu(e.message), a);
      }
      return;
    }
    case "cancel": {
      const req = await ownRequest(ctx, a);
      if (!req || req.requestStatus !== "CONFIRMED") return say(ctx, menu());
      if (req.appointment?.appointmentStatus !== "CONFIRMED") return showActiveStatus(ctx, a);
      await setState(ctx.mr.phone, { step: "ASK_CANCEL_REASON", ref: a });
      return say(ctx, MSG.askCancelReason, a);
    }
    case "resched": {
      const req = await ownRequest(ctx, a);
      if (!req || req.requestStatus !== "CONFIRMED" || req.appointment?.appointmentStatus !== "CONFIRMED") return showActiveStatus(ctx, a);
      await setState(ctx.mr.phone, { step: "ASK_RESCHEDULE_REASON", ref: a });
      return say(ctx, MSG.askRescheduleReason, a);
    }

    case "followup": {
      const req = await ownRequest(ctx, b);
      if (!req) return say(ctx, "Thanks, we already have your answer.");
      await recordFollowUpAnswer(b, a === "yes", ctx.now);
      await setState(ctx.mr.phone, { step: a === "yes" ? "ASK_FEEDBACK" : "ASK_NOT_COMPLETED_REASON", ref: b });
      return;
    }
    case "postresched": {
      const req = await ownRequest(ctx, b);
      if (!req) return say(ctx, menu());
      await closePostVisitFollowUp(b, a === "yes");
      return;
    }
  }
  return say(ctx, menu(`${MSG.didntGet} ${MSG.menu}`));
}

// ---------- end ----------

async function endChat(ctx: RepCtx) {
  const draft = await getDraft(ctx.mr.id);
  if (draft) await abandonDraft(draft, "REP", "Rep ended the chat");
  await clearState(ctx.mr.phone);
  await say(ctx, MSG.conversationEnded);
  // the reply may have been logged in a fresh conversation; close whichever is open
  const open = await prisma.conversation.findFirst({ where: { mrId: ctx.mr.id, status: "OPEN" } });
  if (open) await endConversation(open.id, "COMPLETED", "REP", "Ended by MR");
}
