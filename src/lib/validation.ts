import { z } from "zod";
import { ACTORS, DIRECTIONS, END_REASONS, EVENT_TYPES, MESSAGE_TYPES } from "./constants";
import { normalizePhone } from "./phone";

const optionalText = z
  .string()
  .trim()
  .max(500)
  .optional()
  .nullable()
  .transform((v) => (v ? v : null));

export const phoneSchema = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const p = normalizePhone(v);
    if (!p) {
      ctx.addIssue({ code: "custom", message: "Invalid phone number" });
      return z.NEVER;
    }
    return p;
  });

export const mrCreateSchema = z.object({
  phone: phoneSchema,
  name: z.string().trim().min(1, "Name is required").max(120),
  company: optionalText,
  companyAddress: optionalText,
  email: z
    .union([z.email(), z.literal(""), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
  territory: optionalText,
  designation: optionalText,
  employeeId: optionalText,
  division: optionalText,
  altContactPhone: optionalText,
  altContactEmail: optionalText,
  notes: z.string().trim().max(2000).optional().nullable().transform((v) => v || null),
});

export const mrUpdateSchema = mrCreateSchema.partial().extend({
  isActive: z.boolean().optional(),
});

/** Payload for logging one message (used by the WhatsApp webhook service). */
export const logMessageSchema = z.object({
  /** The MR's number: sender for IN messages, recipient for OUT messages. */
  phone: phoneSchema,
  direction: z.enum(DIRECTIONS),
  actor: z.enum(ACTORS).optional(),
  type: z.enum(MESSAGE_TYPES).default("TEXT"),
  body: z.string().max(10000),
  waMessageId: z.string().max(200).optional().nullable(),
  deliveryStatus: z.enum(["SENT", "DELIVERED", "READ", "FAILED"]).optional(),
  metadata: z.unknown().optional(),
  /** ISO time the message was actually sent/received; defaults to now. */
  timestamp: z.coerce.date().optional(),
  /** Name from the WhatsApp profile, used only when auto-creating an MR. */
  profileName: z.string().max(120).optional(),
});

export const endConversationSchema = z.object({
  reason: z.enum(END_REASONS).default("MANUAL"),
  note: z.string().max(1000).optional().nullable(),
  actor: z.enum(ACTORS).default("SYSTEM"),
});

export const eventSchema = z.object({
  eventType: z.enum(EVENT_TYPES),
  actor: z.enum(ACTORS),
  mrId: z.string().optional().nullable(),
  phone: phoneSchema.optional(),
  conversationId: z.string().optional().nullable(),
  requestRef: z.string().max(50).optional().nullable(),
  oldState: z.string().max(50).optional().nullable(),
  newState: z.string().max(50).optional().nullable(),
  note: z.string().max(2000).optional().nullable(),
  metadata: z.unknown().optional(),
});

export type MRCreateInput = z.infer<typeof mrCreateSchema>;
export type MRUpdateInput = z.infer<typeof mrUpdateSchema>;
export type LogMessageInput = z.infer<typeof logMessageSchema>;
export type EndConversationInput = z.infer<typeof endConversationSchema>;
export type EventInput = z.infer<typeof eventSchema>;
