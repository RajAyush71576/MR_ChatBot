import { humanize } from "@/lib/format";

const tone = {
  green: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  gray: "bg-slate-100 text-slate-600 ring-slate-500/20",
  blue: "bg-sky-50 text-sky-700 ring-sky-600/20",
  amber: "bg-amber-50 text-amber-700 ring-amber-600/20",
  red: "bg-red-50 text-red-700 ring-red-600/20",
  violet: "bg-violet-50 text-violet-700 ring-violet-600/20",
};

export function Badge({ children, color = "gray" }: { children: React.ReactNode; color?: keyof typeof tone }) {
  return (
    <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${tone[color]}`}>
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  return <Badge color={status === "OPEN" ? "green" : "gray"}>{humanize(status)}</Badge>;
}

export function ActiveBadge({ active }: { active: boolean }) {
  return <Badge color={active ? "green" : "red"}>{active ? "Active" : "Inactive"}</Badge>;
}

const EVENT_COLORS: Record<string, keyof typeof tone> = {
  CONVERSATION_STARTED: "green",
  CONVERSATION_ENDED: "gray",
  MR_CREATED: "blue",
  MR_UPDATED: "blue",
  MR_ACTIVATED: "blue",
  MR_DEACTIVATED: "red",
  CARD_SUBMITTED: "blue",
  OPTIONS_OFFERED: "blue",
  OPTION_SELECTED: "blue",
  APPROVAL: "green",
  REJECTION: "red",
  ESCALATION: "amber",
  REMINDER: "amber",
  CANCELLATION: "red",
  REQUEST: "blue",
  PASS_ISSUED: "green",
  CHECK_IN: "green",
  OUTCOME: "blue",
  FEEDBACK_SUBMITTED: "blue",
  RESCHEDULE_REQUESTED: "amber",
  RESCHEDULE_APPROVED: "green",
  RESCHEDULE_REJECTED: "red",
};

export function EventBadge({ type }: { type: string }) {
  return <Badge color={EVENT_COLORS[type] ?? "violet"}>{humanize(type)}</Badge>;
}

const REQUEST_COLORS: Record<string, keyof typeof tone> = {
  DRAFT: "gray",
  SUBMITTED: "amber",
  OPTIONS_SENT: "blue",
  AWAITING_PC_APPROVAL: "amber",
  CONFIRMED: "green",
  ESCALATED: "red",
  CANCELLED: "gray",
  CLOSED: "gray",
};

const APPOINTMENT_COLORS: Record<string, keyof typeof tone> = {
  SELECTED_PENDING_APPROVAL: "amber",
  CONFIRMED: "green",
  RESCHEDULE_REQUESTED: "amber",
  CANCELLED: "gray",
};

export function AppointmentStatusBadge({ status }: { status: string }) {
  return <Badge color={APPOINTMENT_COLORS[status] ?? "gray"}>{humanize(status)}</Badge>;
}

export function RequestStatusBadge({ status }: { status: string }) {
  return <Badge color={REQUEST_COLORS[status] ?? "gray"}>{humanize(status)}</Badge>;
}
