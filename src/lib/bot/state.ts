import { prisma } from "../db";
import { HOUR } from "../time";

/** The question the bot is waiting on for a phone number (MR or staff). */
export type ChatStep =
  | "ASK_NAME"
  | "ASK_EMAIL"
  | "ASK_VISITING_CARD"
  | "AWAIT_CARD_CONFIRM"
  | "AWAIT_FIELD_EDIT_CHOICE"
  | "ASK_FIELD_NAME"
  | "ASK_FIELD_EMAIL"
  | "ASK_FIELD_COMPANY"
  | "ASK_FIELD_ADDRESS"
  | "INTAKE"
  | "ASK_DOCTOR_NAME"
  | "ASK_CANCEL_REASON"
  | "ASK_RESCHEDULE_REASON"
  | "ASK_MODIFY_SLOT"
  | "ASK_FEEDBACK"
  | "ASK_NOT_COMPLETED_REASON"
  // PC appointment-option wizard
  | "PC_ASK_DOCTOR"
  | "PC_ASK_DATE"
  | "PC_ASK_TIME"
  | "PC_ASK_LOCATION"
  | "PC_ASK_INSTRUCTIONS"
  // PC modify-slot wizard: MR already gave a date, PC just supplies the time
  | "PC_ASK_MODIFY_TIME";

export interface ChatStateValue {
  step: ChatStep;
  /** Request the step is about */
  ref?: string;
  /** Appointment option being modified, while awaiting the MR's preferred slot */
  optionId?: string;
  /** The most recently submitted visiting card, while awaiting confirmation */
  cardId?: string;
  /** Email / company / address pending confirmation (from OCR or manual edit), not yet written to MR */
  stagedEmail?: string | null;
  stagedCompany?: string | null;
  stagedAddress?: string | null;
  /** PC's in-progress appointment option, staged field by field */
  pcDoctorName?: string;
  pcDate?: string;
  pcTime?: string;
  pcLocation?: string;
  /** "confirm" (single named doctor, auto-sent once details are in) vs "addmore" (PC explicitly sends when ready) */
  pcFlow?: "confirm" | "addmore";
}

const MAX_AGE = 24 * HOUR;

export async function getState(phone: string): Promise<ChatStateValue | null> {
  const row = await prisma.chatState.findUnique({ where: { phone } });
  if (!row || Date.now() - row.updatedAt.getTime() > MAX_AGE) return null;
  return { step: row.step as ChatStep, ...(row.data ? JSON.parse(row.data) : {}) };
}

export async function setState(phone: string, { step, ...data }: ChatStateValue) {
  const payload = { step, data: JSON.stringify(data) };
  await prisma.chatState.upsert({ where: { phone }, create: { phone, ...payload }, update: payload });
}

export async function clearState(phone: string) {
  await prisma.chatState.deleteMany({ where: { phone } });
}
