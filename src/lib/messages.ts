import { SPECIFIC_PERSON_NAME } from "./constants";
import { dayKey, fmtClock, fmtDay, fmtSlot } from "./time";
import type { Button, OutContent } from "./whatsapp";

/**
 * Message wording for the MR / PC WhatsApp conversation flow (see
 * AGENTS.md). Kept in one place so it can be reviewed and tuned without
 * touching the flow.
 */

export interface MRView {
  name: string | null;
  email: string | null;
  company: string | null;
  companyAddress: string | null;
  phone: string;
}

export interface RequestView {
  ref: string;
  purpose: string | null;
  requestedPersonType: string | null;
  doctorPreferenceMode: string | null;
  doctorPreferenceName: string | null;
  mr: MRView;
}

export interface OptionView {
  id: string;
  doctorName: string;
  location: string | null;
  instructions: string | null;
  scheduledAt: Date;
}

export interface AppointmentView {
  ref: string;
  purpose: string | null;
  requestedPersonType: string | null;
  mr: MRView;
  selectedOption: OptionView | null;
}

const rep = (r: { mr: MRView }) => r.mr.name ?? `+${r.mr.phone}`;
const company = (r: { mr: MRView }) => r.mr.company ?? "(not given)";
const address = (r: { mr: MRView }) => r.mr.companyAddress ?? "(not given)";
const isSpecificPerson = (r: { requestedPersonType: string | null }) => r.requestedPersonType === "SPECIFIC_PERSON";
const personLabel = (r: { requestedPersonType: string | null }) => (isSpecificPerson(r) ? "Person" : "Doctor");
const doctor = (a: AppointmentView) => a.selectedOption?.doctorName ?? (isSpecificPerson(a) ? SPECIFIC_PERSON_NAME : "the doctor");
const when = (a: AppointmentView) => (a.selectedOption ? fmtSlot(a.selectedOption.scheduledAt) : "(no date)");
const requestedWhom = (r: RequestView) => {
  if (isSpecificPerson(r)) return `Requested Person:\n${r.doctorPreferenceName ?? SPECIFIC_PERSON_NAME}`;
  if (r.doctorPreferenceMode === "NAMED") return `Requested Doctor:\n${r.doctorPreferenceName}`;
  if (r.doctorPreferenceMode === "ANY") return "Requested Doctor:\nAny available doctor";
  return "Requested Doctor:\n(not specified)";
};

const ASK_DATE = "What date? (e.g. 15 Dec, 2026-12-15, tomorrow)";
const ASK_TIME = "What time? (e.g. 3:30 PM or 15:30)";
const ASK_LOCATION = "Where will the MR meet the doctor? (location/room — or type SKIP)";
const ASK_INSTRUCTIONS = "Any instructions for the MR? (or type SKIP)";

/** "Doctor: X\nDate: Y\nTime: Z\nLocation: W" block shared by the proposal and review screens. */
function appointmentBlock(label: string, doctorName: string, option: OptionView) {
  const lines = [
    `${label}: ${doctorName}`,
    `Date: ${fmtDay(dayKey(option.scheduledAt))}`,
    `Time: ${fmtClock(option.scheduledAt)}`,
    `Location: ${option.location ?? "(see Purchase Coordinator)"}`,
  ];
  return lines.join("\n") + (option.instructions ? `\n\n${option.instructions}` : "");
}

export const MSG = {
  // ---- onboarding ----
  greetingNew: "🙏 *Namah Shivaya*.\n\nTo get started, may I know your name?",
  greeting: (name: string | null) => `🙏 *Namah Shivaya*${name ? ` ${name}` : ""}!`,
  invalidName: "Please type your full name.",
  askEmail: "Thank you! Please enter your email address.",
  invalidEmail: "That doesn't look like a valid email address. Please enter a valid email address.",
  askVisitingCard: "Please upload a clear photograph of your visiting card so that we can retrieve your professional details.",
  cardUnclear: "We couldn't clearly read your visiting card.\n\nPlease select an option:",
  cardVerify: (f: { name: string | null; email: string | null; company: string | null; address: string | null }) =>
    `Please verify your details:\n\nName: ${f.name ?? "(not given)"}\n\nEmail: ${f.email ?? "(not given)"}\n\nCompany: ${f.company ?? "(not given)"}\n\nAddress: ${f.address ?? "(not given)"}\n\nAre these details correct?`,
  fieldEditIntro: "Which details would you like to update?",
  askUpdatedField: {
    name: "Please enter your updated name.",
    email: "Please enter your updated email.",
    company: "Please enter your updated company name.",
    address: "Please enter your updated address.",
  } as Record<"name" | "email" | "company" | "address", string>,
  verifiedIntro: "Your details have been successfully verified.\n\nWhat would you like to do?",
  notRegistered: "Sorry, this number is not registered for visit booking. Please contact the Purchase Coordinator.",
  menu: "What would you like to do?",
  help:
    "I can book hospital visits for you.\n\n" +
    "• *Book a Visit*: request a new visit\n" +
    "• For anything else, please contact your Purchase Coordinator.\n" +
    "• *MENU*: show the options\n" +
    "• *END*: close this chat",
  didntGet: "Sorry, I didn't understand that.",

  // ---- booking: purpose + whom to meet ----
  askPurpose: "Please tell us the purpose of your visit.",
  askWhomToMeet: "Whom would you like to meet?",
  askDoctorHow: "How would you like to proceed?",
  askDoctorName: "Please enter the name of the doctor you would like to meet.",
  specificPersonIntro: "Please select the person you would like to meet.",
  confirm: (r: RequestView) =>
    `Please confirm your request:\n\nPurpose: ${r.purpose}\n${requestedWhom(r)}\n\nName: ${rep(r)}\nCompany: ${company(r)}`,
  submitted: (r: RequestView) =>
    `Thanks! Your request ${r.ref} has been sent to the Purchase Coordinator. I'll message you with appointment options as soon as they're ready.`,
  draftCancelled: "OK, I've discarded that request.",
  conversationEnded: "Thanks! This conversation is now closed. Message again any time to start a new one.",
  escalation: (contacts: string) =>
    "We haven't heard back from the Purchase Coordinator yet. Please contact them directly." + (contacts ? `\n${contacts}` : ""),

  // ---- appointment options / selection ----
  noOptionsYet: "The Purchase Coordinator is still arranging your appointment — I'll message you as soon as options are ready.",
  optionsIntro: "Your doctor appointment options are ready.\n\nPlease select the doctor you would like to visit.",
  proposedAppointment: (a: AppointmentView, option: OptionView) =>
    `Your appointment request has been reviewed.\n\nPlease find the proposed appointment details:\n\n${appointmentBlock(personLabel(a), option.doctorName, option)}\n\nWould you like to confirm this visit?`,
  optionReview: (a: AppointmentView, option: OptionView) =>
    `${appointmentBlock(personLabel(a), option.doctorName, option)}\n\nWould you like to confirm this visit?`,
  selectionSent: "Thanks, I've sent your choice to the Purchase Coordinator for approval.",
  selectionRejected: "The Purchase Coordinator suggested different options for your visit. Please pick one:",
  requestDeclined: (note?: string | null) =>
    `Your visit request couldn't be accommodated.${note ? ` ${note}` : ""} Please contact the Purchase Coordinator for details.`,
  askModifySlot: "Please tell us your preferred date for this visit. (e.g. 15 Dec, 2026-12-15, tomorrow)",
  modifyDateBad: "Sorry, I couldn't read that date. Try e.g. 15 Dec, 2026-12-15, or tomorrow.",
  modifySlotSent: "Thanks — we've sent your preferred date to the Purchase Coordinator. We'll message you once it's confirmed.",

  // ---- confirmation ----
  confirmed: (a: AppointmentView) =>
    `🙏 *Namah Shivaya*\n\nYour visit has been successfully confirmed!\n\nAppointment Details:\n\n` +
    `${personLabel(a)}: ${doctor(a)}\nDate: ${a.selectedOption ? fmtDay(dayKey(a.selectedOption.scheduledAt)) : "(no date)"}\n` +
    `Time: ${a.selectedOption ? fmtClock(a.selectedOption.scheduledAt) : "(no time)"}\n` +
    `Location: ${a.selectedOption?.location ?? "(see Purchase Coordinator)"}\n\nStatus: Confirmed\n\nThank you!` +
    (a.selectedOption?.instructions ? `\n\n${a.selectedOption.instructions}` : ""),

  // ---- cancel / reschedule ----
  confirmCancel: (a: AppointmentView) => `Cancel your visit to ${doctor(a)} on ${when(a)}?`,
  askCancelReason: "Please tell us the reason for cancelling.",
  cancelDone: "Your visit has been cancelled.",
  askRescheduleReason: "Please tell us the reason for rescheduling.",
  rescheduleSent: "Thanks — your reschedule request has been sent to the Purchase Coordinator for review.",
  rescheduleApproved: "Your reschedule was approved. The Purchase Coordinator has new options for you:",
  rescheduleRejected:
    "The Purchase Coordinator was unable to accommodate your reschedule request, so your original visit has been cancelled. Please contact them to arrange a new visit.",
  rescheduleAlreadyPending: "You already have a reschedule request awaiting the Purchase Coordinator's review.",
  tooLateToChange: "This visit has already started, so it can't be changed now.",

  // ---- status / visits ----
  noVisits: "You have no active visit request.",
  visitStatusDraft: "You have an unfinished visit request. Let's pick up where we left off.",
  visitStatusSubmitted: (r: RequestView) => `Your request ${r.ref} is with the Purchase Coordinator.`,
  visitStatusOptionsSent: (r: RequestView) => `Your request ${r.ref} has appointment options waiting for you.`,
  visitStatusAwaitingApproval: (r: RequestView) => `Your request ${r.ref}: your selection is awaiting the Purchase Coordinator's approval.`,

  // ---- post-visit ----
  followUpQuestion: (a: AppointmentView) => `Has your meeting with ${doctor(a)} been completed?`,
  askFeedback: "Great! Please share any feedback about the visit.",
  feedbackThanks: "Thanks for the feedback!",
  askNotCompletedReason: "Sorry to hear that. Please tell us what happened.",
  offerPostVisitReschedule: "Would you like to request a new meeting?",
  postVisitClosedThanks: "Thanks for letting us know.",

  // ---- to the Purchase Coordinator ----
  newRequestToPC: (r: RequestView): OutContent => {
    const lines = [
      `Name: ${rep(r)}`,
      `Email: ${r.mr.email ?? "(not given)"}`,
      `Company: ${company(r)}`,
      `Address: ${address(r)}`,
    ];
    if (isSpecificPerson(r)) {
      return {
        text:
          `*New Specific Person Appointment Request*\n\nMR Details:\n- ${lines.join("\n- ")}\n\n` +
          `Purpose of Visit:\n${r.purpose}\n\nRequested Person:\n${r.doctorPreferenceName ?? SPECIFIC_PERSON_NAME}\n\n` +
          `Please provide appointment details.`,
        buttons: [{ id: `pc:confirm:${r.ref}`, title: "Confirm Appointment" }],
      };
    }
    const named = r.doctorPreferenceMode === "NAMED";
    const buttons: Button[] = named
      ? [{ id: `pc:confirm:${r.ref}`, title: "Confirm Appointment" }, { id: `pc:addoptions:${r.ref}`, title: "Add More Doctor" }]
      : [{ id: `pc:addoptions:${r.ref}`, title: "Add Doctor Options" }];
    return {
      text:
        `*New Doctor Appointment Request*\n\nMR Details:\n- ${lines.join("\n- ")}\n\n` +
        `Visit Purpose:\n${r.purpose}\n\n${requestedWhom(r)}\n\nPlease review this appointment request.`,
      buttons,
    };
  },
  pcReminder: (r: RequestView) => `Reminder: ${rep(r)}'s visit request ${r.ref} still needs appointment options.`,
  pcSelectionNotify: (a: AppointmentView, option: OptionView) =>
    `${rep(a)} selected: ${option.doctorName}, ${fmtSlot(option.scheduledAt)}. Approve this appointment?`,
  pcDecisionDone: (ref: string, status: string) => `${ref} is now: ${status}.`,
  pcAlreadyDecided: (ref: string, status: string) => `${ref} was already handled (${status}).`,
  pcNonePending: "No requests are waiting for you.",
  pcHelp:
    "Coordinator commands:\n• *PENDING*: list requests waiting for you\n• *OPTIONS REQ-…*: add appointment options for a request\n• *APPROVE REQ-…* / *REJECT REQ-…*: approve or reject the MR's selection\n• *HELP*: this list\nOr use the dashboard. Other messages are logged but not answered.",
  pcRescheduleNotify: (reason: string, a: AppointmentView) =>
    `${rep(a)} requested to reschedule their visit (${doctor(a)}, was ${when(a)}). Reason: ${reason}\n\nApprove or reject?`,
  pcRescheduleDecisionDone: (ref: string, approved: boolean) =>
    `Reschedule for ${ref} ${approved ? "approved — add new appointment options" : "rejected — the visit is cancelled"}.`,
  pcAddOptionsPrompt: (r: RequestView) => `Reschedule for ${r.ref} approved. Add new appointment options for ${rep(r)}:`,
  pcModifySlotNotify: (r: RequestView, option: OptionView, preferredDay: string) => {
    const lines = [
      `Name: ${rep(r)}`,
      `Email: ${r.mr.email ?? "(not given)"}`,
      `Company: ${company(r)}`,
      `Address: ${address(r)}`,
    ];
    return (
      `*${rep(r)} would like to change their visit request*\n\nMR Details:\n- ${lines.join("\n- ")}\n\n` +
      `Visit Purpose:\n${r.purpose}\n\n${requestedWhom(r)}\n\n` +
      `Previously Proposed:\n${option.doctorName}, ${fmtSlot(option.scheduledAt)}${option.location ? ` · ${option.location}` : ""}\n\n` +
      `MR's Preferred Date:\n${fmtDay(preferredDay)}\n\nConfirm this new date (you'll be asked for a time), or cancel to keep the original slot on offer.`
    );
  },
  pcCancelNotice: (a: AppointmentView, reason: string | null) =>
    `Cancelled: ${rep(a)} (${company(a)}), ${when(a)} with ${doctor(a)}.${reason ? ` Reason: ${reason}` : ""}`,
  pcWithdrawnNotice: (r: RequestView) => `${rep(r)} withdrew visit request ${r.ref}.`,

  // ---- PC appointment-option wizard ----
  pcOptionStart: (r: RequestView) => `Adding an appointment option for ${r.ref} (${rep(r)}). Who is the doctor?`,
  pcConfirmIntro: (doctorName: string) =>
    `Please provide the appointment details for ${doctorName}.\n\n1. Appointment Date\n2. Appointment Time\n3. Appointment Location\n\n${ASK_DATE}`,
  pcOptionAskDoctor: "Who is the doctor?",
  pcOptionAskDate: ASK_DATE,
  pcOptionBadDate: "Sorry, I couldn't read that date. Try e.g. 15 Dec, 2026-12-15, or tomorrow.",
  pcOptionAskTime: ASK_TIME,
  pcOptionBadTime: "Sorry, I couldn't read that time. Try e.g. 3:30 PM or 15:30.",
  pcOptionAskLocation: ASK_LOCATION,
  pcOptionAskInstructions: ASK_INSTRUCTIONS,
  pcOptionAdded: (doctorName: string, when: string, location: string | null) =>
    `Added: ${doctorName}, ${when}${location ? ` · ${location}` : ""}.\n\nAdd another doctor, or send these to the MR?`,
  pcOptionSentAuto: (doctorName: string) => `Thanks — the proposed appointment with ${doctorName} has been sent to the MR for confirmation.`,
  pcOptionCancelled: "OK, no option added.",
  pcOptionsSentConfirm: (ref: string) => `Options sent to the MR for ${ref}.`,
  pcOptionNoActiveRequest: (ref: string) => `${ref} can't receive appointment options right now (check its status on the dashboard).`,
  pcOptionBadRef: "I couldn't find that request. Reply PENDING for the list, or check the ref and try again.",

  // ---- to the doctor ----
  doctorFyi: (a: AppointmentView) =>
    `FYI: ${rep(a)} from ${company(a)} is booked to see you at ${when(a)}. No action needed.`,
  doctorCancel: (a: AppointmentView, oldWhen: string) =>
    `FYI: ${rep(a)} from ${company(a)} has cancelled the visit on ${oldWhen}. No action needed.`,
};
