import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtDuration, humanize } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { StatusBadge } from "@/components/badges";
import { SimulateForm } from "@/components/simulate-form";

export default async function ConversationsPage({ searchParams }: PageProps<"/conversations">) {
  const sp = await searchParams;
  const status = typeof sp.status === "string" ? sp.status : "";
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const from = typeof sp.from === "string" ? sp.from : "";
  const to = typeof sp.to === "string" ? sp.to : "";

  const where: Prisma.ConversationWhereInput = {};
  if (status === "OPEN" || status === "CLOSED") where.status = status;
  if (q) {
    const digits = q.replace(/\D/g, "");
    where.mr = {
      OR: [
        { name: { contains: q } },
        { company: { contains: q } },
        ...(digits ? [{ phone: { contains: digits } }] : []),
      ],
    };
  }
  if (from || to) {
    where.startedAt = {
      ...(from ? { gte: new Date(`${from}T00:00:00+05:30`) } : {}),
      ...(to ? { lte: new Date(`${to}T23:59:59.999+05:30`) } : {}),
    };
  }

  const conversations = await prisma.conversation.findMany({
    where,
    orderBy: { startedAt: "desc" },
    include: { mr: true },
    take: 200,
  });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Conversations</h1>

      <div className="flex flex-wrap items-start justify-between gap-6">
        <form className="flex flex-wrap items-end gap-2">
          <div>
            <label className="label">MR</label>
            <input name="q" defaultValue={q} placeholder="Name, company or phone" className="input w-56" />
          </div>
          <div>
            <label className="label">Status</label>
            <select name="status" defaultValue={status} className="input w-32">
              <option value="">All</option>
              <option value="OPEN">Open</option>
              <option value="CLOSED">Closed</option>
            </select>
          </div>
          <div>
            <label className="label">From</label>
            <input type="date" name="from" defaultValue={from} className="input" />
          </div>
          <div>
            <label className="label">To</label>
            <input type="date" name="to" defaultValue={to} className="input" />
          </div>
          <button className="btn btn-secondary">Filter</button>
        </form>

        <details className="card w-full max-w-md p-4">
          <summary className="cursor-pointer text-sm font-medium">Log a test message</summary>
          <div className="mt-3">
            <SimulateForm />
            <p className="mt-2 text-xs text-slate-500">Unknown numbers are auto-added as MRs, like the bot will do.</p>
          </div>
        </details>
      </div>

      <div className="card overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>MR</th>
              <th>Started</th>
              <th>Last message</th>
              <th>Duration</th>
              <th>Messages</th>
              <th>Status</th>
              <th>End reason</th>
            </tr>
          </thead>
          <tbody>
            {conversations.length === 0 && (
              <tr><td colSpan={7} className="py-10 text-center text-slate-500">No conversations found</td></tr>
            )}
            {conversations.map((c) => (
              <tr key={c.id}>
                <td>
                  <Link href={`/conversations/${c.id}`} className="font-medium text-emerald-700 hover:underline">
                    {c.mr.name ?? formatPhone(c.mr.phone)}
                  </Link>
                  {c.mr.company && <div className="text-xs text-slate-500">{c.mr.company}</div>}
                </td>
                <td>{fmtDateTime(c.startedAt)}</td>
                <td>{fmtDateTime(c.lastMessageAt)}</td>
                <td>{fmtDuration(c.startedAt, c.endedAt ?? c.lastMessageAt)}</td>
                <td className="tabular-nums">{c.messageCount}</td>
                <td><StatusBadge status={c.status} /></td>
                <td>{c.endReason ? humanize(c.endReason) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
