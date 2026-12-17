import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { REQUEST_STATUSES } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { fmtDateTime, humanize } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { fmtSlot } from "@/lib/time";
import { RequestStatusBadge } from "@/components/badges";

export default async function RequestsPage({ searchParams }: PageProps<"/requests">) {
  const sp = await searchParams;
  const status = typeof sp.status === "string" ? sp.status : "";
  const q = typeof sp.q === "string" ? sp.q.trim() : "";

  const where: Prisma.VisitRequestWhereInput = {};
  if (status === "open") where.requestStatus = { in: ["SUBMITTED", "OPTIONS_SENT", "AWAITING_PC_APPROVAL", "ESCALATED"] };
  else if (status) where.requestStatus = status;
  else where.requestStatus = { not: "DRAFT" };
  if (q) {
    where.OR = [
      { ref: { contains: q.toUpperCase() } },
      { mr: { name: { contains: q } } },
      { mr: { company: { contains: q } } },
      { doctorPreferenceName: { contains: q } },
    ];
  }

  const requests = await prisma.visitRequest.findMany({
    where,
    include: { mr: true, appointment: { include: { selectedOption: true } } },
    orderBy: { createdAt: "desc" },
    take: 300,
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Visit requests</h1>
        <p className="mt-1 text-sm text-slate-500">Every request and where it is in its life cycle.</p>
      </div>

      <form className="flex flex-wrap gap-2">
        <input name="q" defaultValue={q} placeholder="Ref, rep, company or doctor" className="input w-72" />
        <select name="status" defaultValue={status} className="input w-56">
          <option value="">All (except drafts)</option>
          <option value="open">Waiting for decision</option>
          {REQUEST_STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
        </select>
        <button className="btn btn-secondary">Filter</button>
      </form>

      <div className="card overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>Request</th>
              <th>Rep</th>
              <th>Doctor preference</th>
              <th>Visit</th>
              <th>Status</th>
              <th>Submitted</th>
            </tr>
          </thead>
          <tbody>
            {requests.length === 0 && (
              <tr><td colSpan={6} className="py-10 text-center text-slate-500">No requests</td></tr>
            )}
            {requests.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link href={`/requests/${r.ref}`} className="font-mono text-xs font-medium text-emerald-700 hover:underline">{r.ref}</Link>
                </td>
                <td>
                  <div>{r.mr.name ?? formatPhone(r.mr.phone)}</div>
                  <div className="text-xs text-slate-500">{r.mr.company ?? "—"}</div>
                </td>
                <td className="text-xs">
                  {r.doctorPreferenceMode === "NAMED" ? r.doctorPreferenceName : r.doctorPreferenceMode ? humanize(r.doctorPreferenceMode) : "—"}
                </td>
                <td className="text-xs whitespace-nowrap">
                  {r.appointment?.selectedOption ? fmtSlot(r.appointment.selectedOption.scheduledAt) : "—"}
                </td>
                <td>
                  <RequestStatusBadge status={r.requestStatus} />
                  {r.closeReason && <div className="mt-1 text-xs text-slate-500">{humanize(r.closeReason)}</div>}
                </td>
                <td className="text-xs whitespace-nowrap text-slate-500">{fmtDateTime(r.submittedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
