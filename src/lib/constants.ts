export const DIRECTIONS = ["IN", "OUT"] as const;

export const ACTORS = [
  "REP",
  "BOT",
  "COORDINATOR",
  "DOCTOR",
  "ADMIN",
  "SYSTEM",
] as const;

export const MESSAGE_TYPES = [
  "TEXT",
  "INTERACTIVE",
  "TEMPLATE",
  "IMAGE",
  "DOCUMENT",
  "LOCATION",
  "OTHER",
] as const;

export const CONVERSATION_STATUSES = ["OPEN", "CLOSED"] as const;

export const END_REASONS = [
  "COMPLETED",
  "IDLE_TIMEOUT",
  "MANUAL",
  "REJECTED",
  "ESCALATED",
  "CANCELLED",
  "ERROR",
] as const;

// Event types: registry/conversation events, plus the visit-request,
// appointment, reschedule and follow-up lifecycle.
export const EVENT_TYPES = [
  "MR_CREATED",
  "MR_UPDATED",
  "MR_ACTIVATED",
  "MR_DEACTIVATED",
  "CONVERSATION_STARTED",
  "CONVERSATION_ENDED",
  "CARD_SUBMITTED",
  "REQUEST",
  "STATE_CHANGE",
  "OPTIONS_OFFERED",
  "OPTION_SELECTED",
  "MODIFICATION_REQUESTED",
  "APPROVAL",
  "REJECTION",
  "REMINDER",
  "ESCALATION",
  "CANCELLATION",
  "RESCHEDULE_REQUESTED",
  "RESCHEDULE_APPROVED",
  "RESCHEDULE_REJECTED",
  "OUTCOME",
  "FEEDBACK_SUBMITTED",
  "NOTE",
] as const;

/** VisitRequest.requestStatus — request progress only (see Appointment/FollowUp for the rest). */
export const REQUEST_STATUSES = [
  "DRAFT",
  "SUBMITTED",
  "OPTIONS_SENT",
  "AWAITING_PC_APPROVAL",
  "CONFIRMED",
  "ESCALATED",
  "CANCELLED",
  "CLOSED",
] as const;

/** Requests still in play (not final, not a draft). */
export const ACTIVE_REQUEST_STATUSES = [
  "SUBMITTED",
  "OPTIONS_SENT",
  "AWAITING_PC_APPROVAL",
  "CONFIRMED",
  "ESCALATED",
] as const;

/** Appointment.appointmentStatus — booking progress only. */
export const APPOINTMENT_STATUSES = [
  "SELECTED_PENDING_APPROVAL",
  "CONFIRMED",
  "RESCHEDULE_REQUESTED",
  "CANCELLED",
] as const;

/** RescheduleRequest.status */
export const RESCHEDULE_STATUSES = ["PENDING_REVIEW", "APPROVED", "REJECTED"] as const;

/** FollowUp.followUpStatus */
export const FOLLOWUP_STATUSES = [
  "PENDING",
  "QUESTION_SENT",
  "MEETING_COMPLETED",
  "MEETING_NOT_COMPLETED",
  "RESCHEDULE_REQUESTED_POST_VISIT",
  "CLOSED_NO_ACTION",
] as const;

/** VisitRequest.doctorPreferenceMode */
export const DOCTOR_PREFERENCE_MODES = ["NAMED", "ANY", "NONE"] as const;

/** VisitRequest.requestedPersonType — who the MR asked to meet */
export const REQUESTED_PERSON_TYPES = ["DOCTOR", "SPECIFIC_PERSON"] as const;

/** The only option offered under "Specific Person" (see AGENTS.md section 5). */
export const SPECIFIC_PERSON_NAME = "Dr. Shalu Mridha";

export const STAFF_ROLES = ["COORDINATOR"] as const;

export type Direction = (typeof DIRECTIONS)[number];
export type Actor = (typeof ACTORS)[number];
export type MessageType = (typeof MESSAGE_TYPES)[number];
export type EndReason = (typeof END_REASONS)[number];
export type EventType = (typeof EVENT_TYPES)[number];
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];
export type RescheduleStatus = (typeof RESCHEDULE_STATUSES)[number];
export type FollowUpStatus = (typeof FOLLOWUP_STATUSES)[number];
export type DoctorPreferenceMode = (typeof DOCTOR_PREFERENCE_MODES)[number];
export type RequestedPersonType = (typeof REQUESTED_PERSON_TYPES)[number];
export type StaffRole = (typeof STAFF_ROLES)[number];

export const IDLE_MINUTES = Number(process.env.CONVERSATION_IDLE_MINUTES ?? 1440);

const num = (v: string | undefined, d: number) => (v && !Number.isNaN(Number(v)) ? Number(v) : d);

/** Business rules, all overridable from .env. */
export const RULES = {
  /** Single PC reminder this many wall-clock hours after the request reaches the PC */
  pcReminderAfterHours: num(process.env.PC_REMINDER_AFTER_HOURS, 4),
  /** Escalate to the MR (with the PC's number) this many wall-clock hours after reaching the PC, if still un-actioned */
  pcEscalationAfterHours: num(process.env.PC_ESCALATION_AFTER_HOURS, 24),
  /** Ask the post-visit question this long after the scheduled appointment time */
  followUpAfterMinutes: num(process.env.FOLLOWUP_AFTER_MINUTES, 15),
  /** Drafts untouched this long are closed */
  draftExpiryHours: num(process.env.DRAFT_EXPIRY_HOURS, 24),
};
