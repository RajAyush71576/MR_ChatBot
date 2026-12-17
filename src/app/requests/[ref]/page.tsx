import Link from "next/link";
import { notFound } from "next/navigation";
import {
  addAppointmentOptionAction,
  approveSelectionAction,
  cancelAppointmentAction,
  decideRescheduleAction,
  rejectSelectionAction,
  sendOptionsAction,
  withdrawRequestAction,
} from "@/app/visit-actions";
import { prisma } from "@/lib/db";
import { currentOptionRound, getRequest } from "@/lib/services/visit";
import { fmtDateTime, humanize } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { fmtSlot } from "@/lib/time";
import { ActionButton, ActionForm, SubmitButton } from "@/components/action-form";
import { AppointmentStatusBadge, Badge, EventBadge, RequestStatusBadge } from "@/components/badges";

type Item =
  | { kind: "event"; at: Date; id: string; eventType: string; actor: string; oldState: string | null; newState: string | null; note: string | null }
  | { kind: "staff"; at: Date; id: string; direction: string; actor: string; body: string; deliveryStatus: string | null; name: string };

export default async function RequestPage({ params }: PageProps<"/requests/[ref]">) {
  const { ref } = await params;
  const req = await getRequest({ ref });
  if (!req) notFound();

  const [events, staffMessages, conversations] = await Promise.all([
    prisma.activityEvent.findMany({ where: { requestRef: ref }, orderBy: { createdAt: "asc" } }),
    prisma.staffMessage.findMany({ where: { requestRef: ref }, include: { staff: true }, orderBy: { createdAt: "asc" } }),
    prisma.conversation.findMany({ where: { requestRef: ref }, orderBy: { startedAt: "asc" } }),
  ]);

  const timeline: Item[] = [
    ...events.map((e) => ({ kind: "event" as const, at: e.createdAt, ...e })),
    ...staffMessages.map((m) => ({
      kind: "staff" as const, at: m.createdAt, ...m,
      name: m.staff?.name ?? (m.actor === "DOCTOR" ? "Doctor" : `+${m.phone}`),
    })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());

  const openReschedule = req.appointment?.rescheduleRequests[0]?.status === "PENDING_REVIEW" ? req.appointment.rescheduleRequests[0] : null;
  const currentOptions = req.options.filter((o) => (o.rescheduleRequestId ?? null) === currentOptionRound(req));
  const canAddOptions = ["SUBMITTED", "ESCALATED", "OPTIONS_SENT"].includes(req.requestStatus) || Boolean(openReschedule);
  const canWithdraw = ["DRAFT", "SUBMITTED", "OPTIONS_SENT", "AWAITING_PC_APPROVAL", "ESCALATED"].includes(req.requestStatus);
  const upcoming = !req.appointment?.selectedOption || req.appointment.selectedOption.scheduledAt > new Date();

  const fields: [string, React.ReactNode][] = [
    ["Rep", <Link key="rep" href={`/mrs/${req.mr.id}`} className="text-emerald-700 hover:underline">{req.mr.name ?? formatPhone(req.mr.phone)}</Link>],
    ["Phone", <span key="ph" className="font-mono text-xs">{formatPhone(req.mr.phone)}</span>],
    ["Company", req.mr.company ?? "—"],
    ["Company address", req.mr.companyAddress ?? "—"],
    ["Purpose", req.purpose ?? "—"],
    ["Whom to meet", req.requestedPersonType ? humanize(req.requestedPersonType) : "—"],
    ["Doctor preference", req.doctorPreferenceMode === "NAMED" ? req.doctorPreferenceName : req.doctorPreferenceMode ? humanize(req.doctorPreferenceMode) : "—"],
    ["Confirmed appointment", req.appointment?.selectedOption
      ? `${req.appointment.selectedOption.doctorName}, ${fmtSlot(req.appointment.selectedOption.scheduledAt)}`
      : "—"],
    ["Submitted", fmtDateTime(req.submittedAt)],
    ["PC notified", fmtDateTime(req.pcNotifiedAt)],
    ["Reminder sent", fmtDateTime(req.reminderSentAt)],
    ["Escalated", fmtDateTime(req.escalatedAt)],
    ["PC approved", req.appointment?.pcApprovedAt ? `${fmtDateTime(req.appointment.pcApprovedAt)} by ${req.appointment.pcApprovedBy}` : "—"],
    ["Follow-up", req.appointment?.followUp ? humanize(req.appointment.followUp.followUpStatus) : "—"],
    ["Feedback", req.appointment?.feedback?.text ?? "—"],
  ];

  return (
    <div className="space-y-6">
      <div>
        <Link href="/requests" className="text-sm text-slate-500 hover:underline">← Requests</Link>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="font-mono text-2xl font-semibold">{req.ref}</h1>
          <RequestStatusBadge status={req.requestStatus} />
          {req.appointment && <AppointmentStatusBadge status={req.appointment.appointmentStatus} />}
          {req.closeReason && <Badge>{humanize(req.closeReason)}</Badge>}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="card lg:col-span-2">
          <h2 className="border-b border-slate-200 px-5 py-3 font-medium">Timeline</h2>
          <ol className="divide-y divide-slate-100">
            {timeline.map((i) =>
              i.kind === "event" ? (
                <li key={i.id} className="flex items-start justify-between gap-4 px-5 py-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <EventBadge type={i.eventType} />
                      {(i.oldState || i.newState) && (
                        <span className="text-xs text-slate-500">{humanize(i.oldState ?? "—")} → {humanize(i.newState ?? "—")}</span>
                      )}
                      <span className="text-xs text-slate-400">by {humanize(i.actor)}</span>
                    </div>
                    {i.note && <div className="mt-1 text-sm text-slate-600">{i.note}</div>}
                  </div>
                  <span className="shrink-0 text-xs text-slate-500">{fmtDateTime(i.at)}</span>
                </li>
              ) : (
                <li key={i.id} className="flex items-start justify-between gap-4 bg-slate-50/60 px-5 py-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-500">
                      {i.direction === "OUT" ? `Bot → ${i.name}` : `${i.name} → Bot`} ({humanize(i.actor)})
                      {i.deliveryStatus && ` · ${humanize(i.deliveryStatus)}`}
                    </div>
                    <div className="mt-1 text-sm whitespace-pre-wrap text-slate-700">{i.body}</div>
                  </div>
                  <span className="shrink-0 text-xs text-slate-500">{fmtDateTime(i.at)}</span>
                </li>
              ),
            )}
          </ol>
        </section>

        <aside className="space-y-6">
          {openReschedule && (
            <section className="card space-y-3 p-5">
              <h2 className="font-medium">Reschedule requested</h2>
              <p className="text-sm text-slate-600">&quot;{openReschedule.reason}&quot;</p>
              <div className="flex flex-wrap gap-2">
                <ActionButton action={decideRescheduleAction.bind(null, req.ref, true)} className="btn btn-primary">
                  Approve (add new options below)
                </ActionButton>
                <ActionButton
                  action={decideRescheduleAction.bind(null, req.ref, false)}
                  className="btn btn-danger"
                  confirm="Reject this reschedule? The original visit will be cancelled."
                >
                  Reject (cancels visit)
                </ActionButton>
              </div>
            </section>
          )}

          {req.requestStatus === "AWAITING_PC_APPROVAL" && req.appointment?.pendingOption && (
            <section className="card space-y-3 p-5">
              <h2 className="font-medium">MR&apos;s selection</h2>
              <p className="text-sm text-slate-600">
                {req.appointment.pendingOption.doctorName}, {fmtSlot(req.appointment.pendingOption.scheduledAt)}
                {req.appointment.pendingOption.location && ` · ${req.appointment.pendingOption.location}`}
              </p>
              <div className="flex flex-wrap gap-2">
                <ActionButton action={approveSelectionAction.bind(null, req.ref)} className="btn btn-primary">Approve</ActionButton>
                <ActionButton action={rejectSelectionAction.bind(null, req.ref)} className="btn btn-danger" confirm="Reject this selection? The MR will be asked to pick again.">
                  Reject
                </ActionButton>
              </div>
            </section>
          )}

          {canAddOptions && (
            <section className="card space-y-4 p-5">
              <h2 className="font-medium">Appointment options</h2>
              {currentOptions.length > 0 && (
                <ul className="space-y-1 text-sm text-slate-600">
                  {currentOptions.map((o) => (
                    <li key={o.id}>{o.doctorName}, {fmtSlot(o.scheduledAt)}{o.location && ` · ${o.location}`}</li>
                  ))}
                </ul>
              )}
              <ActionForm action={addAppointmentOptionAction.bind(null, req.id)} className="space-y-3" okText="Option added">
                <input name="doctorName" placeholder="Doctor name" className="input" required />
                <div className="grid grid-cols-2 gap-2">
                  <input name="date" type="date" className="input" required />
                  <input name="time" type="time" className="input" required />
                </div>
                <input name="location" placeholder="Location (optional)" className="input" />
                <textarea name="instructions" placeholder="Instructions (optional)" rows={2} className="input" />
                <SubmitButton className="btn btn-secondary">Add option</SubmitButton>
              </ActionForm>
              {currentOptions.length > 0 && (
                <ActionButton action={sendOptionsAction.bind(null, req.ref)} className="btn btn-primary">
                  {req.requestStatus === "OPTIONS_SENT" ? "Resend options to MR" : "Send options to MR"}
                </ActionButton>
              )}
            </section>
          )}

          {req.requestStatus === "CONFIRMED" && req.appointment?.appointmentStatus === "CONFIRMED" && upcoming && (
            <section className="card p-5">
              <ActionButton action={cancelAppointmentAction.bind(null, req.ref)} className="btn btn-danger" confirm="Cancel this visit? The MR, coordinator and security are told.">
                Cancel visit
              </ActionButton>
            </section>
          )}

          {canWithdraw && (
            <section className="card p-5">
              <ActionButton action={withdrawRequestAction.bind(null, req.ref)} className="btn btn-danger" confirm="Withdraw this request?">
                Withdraw request
              </ActionButton>
            </section>
          )}

          <section className="card p-5 text-sm">
            <h2 className="mb-3 font-medium">Details</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
              {fields.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-slate-500">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="card p-5 text-sm">
            <h2 className="mb-3 font-medium">Rep conversations</h2>
            {conversations.length === 0 && <p className="text-slate-500">None</p>}
            <ul className="space-y-1">
              {conversations.map((c) => (
                <li key={c.id}>
                  <Link href={`/conversations/${c.id}`} className="text-emerald-700 hover:underline">{fmtDateTime(c.startedAt)}</Link>
                  <span className="text-slate-500"> · {c.messageCount} messages · {humanize(c.endReason ?? c.status)}</span>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
