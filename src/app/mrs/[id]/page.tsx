import Link from "next/link";
import { notFound } from "next/navigation";
import { setMRActiveAction, updateMRAction } from "@/app/actions";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtDuration, humanize } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { ActiveBadge, Badge, EventBadge, StatusBadge } from "@/components/badges";
import { MRForm } from "@/components/mr-form";
import { SimulateForm } from "@/components/simulate-form";

export default async function MRDetailPage({ params }: PageProps<"/mrs/[id]">) {
  const { id } = await params;
  const mr = await prisma.mR.findUnique({
    where: { id },
    include: {
      conversations: { orderBy: { startedAt: "desc" } },
      events: { orderBy: { createdAt: "desc" }, take: 30 },
      visitingCards: { orderBy: { submittedAt: "desc" } },
    },
  });
  if (!mr) notFound();

  const totalMessages = mr.conversations.reduce((n, c) => n + c.messageCount, 0);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/mrs" className="text-sm text-slate-500 hover:underline">← MRs</Link>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">{mr.name ?? "Unknown MR"}</h1>
          <ActiveBadge active={mr.isActive} />
          {mr.source === "BOT" && <Badge color="amber">Auto-added by bot</Badge>}
          <form action={setMRActiveAction.bind(null, mr.id, !mr.isActive)} className="ml-auto">
            <button className={mr.isActive ? "btn btn-danger" : "btn btn-secondary"}>
              {mr.isActive ? "Deactivate" : "Reactivate"}
            </button>
          </form>
        </div>
        <p className="mt-1 text-sm text-slate-500">
          {formatPhone(mr.phone)} · {mr.conversations.length} conversations · {totalMessages} messages ·
          added {fmtDateTime(mr.createdAt)}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <section className="card p-6 lg:col-span-3">
          <h2 className="mb-4 font-medium">Details</h2>
          <MRForm action={updateMRAction.bind(null, mr.id)} initial={mr} submitLabel="Save changes" />
        </section>

        <section className="card p-6 lg:col-span-2">
          <h2 className="mb-1 font-medium">Log a test message</h2>
          <p className="mb-4 text-xs text-slate-500">
            Adds a message to this MR&apos;s open conversation (or starts one), exactly as the bot would.
          </p>
          <SimulateForm phone={mr.phone} />
        </section>
      </div>

      {mr.visitingCards.length > 0 && (
        <section className="card p-5">
          <h2 className="mb-3 font-medium">Visiting cards</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {mr.visitingCards.map((card) => (
              <div key={card.id} className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm">
                <a href={`/api/uploads/${card.imageUrl}`} target="_blank" rel="noreferrer">
                  <img src={`/api/uploads/${card.imageUrl}`} alt="Visiting card" className="h-32 w-full rounded object-cover" />
                </a>
                <Badge color={card.extractionStatus === "AUTO_ACCEPTED" ? "green" : "amber"}>{humanize(card.extractionStatus)}</Badge>
                <dl className="space-y-0.5 text-xs text-slate-600">
                  {card.extractedCompany && <div>Company: {card.extractedCompany}</div>}
                  {card.extractedAddress && <div>Address: {card.extractedAddress}</div>}
                  {card.extractedDivision && <div>Division: {card.extractedDivision}</div>}
                  {card.extractedAltPhone && <div>Alt. phone: {card.extractedAltPhone}</div>}
                  {card.extractedAltEmail && <div>Alt. email: {card.extractedAltEmail}</div>}
                </dl>
                <div className="text-xs text-slate-400">{fmtDateTime(card.submittedAt)}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="card overflow-x-auto">
        <h2 className="border-b border-slate-200 px-5 py-3 font-medium">Conversations</h2>
        <table className="table">
          <thead>
            <tr>
              <th>Started</th>
              <th>Ended</th>
              <th>Duration</th>
              <th>Messages</th>
              <th>Status</th>
              <th>End reason</th>
            </tr>
          </thead>
          <tbody>
            {mr.conversations.length === 0 && (
              <tr><td colSpan={6} className="py-8 text-center text-slate-500">No conversations yet</td></tr>
            )}
            {mr.conversations.map((c) => (
              <tr key={c.id}>
                <td>
                  <Link href={`/conversations/${c.id}`} className="text-emerald-700 hover:underline">
                    {fmtDateTime(c.startedAt)}
                  </Link>
                </td>
                <td>{fmtDateTime(c.endedAt)}</td>
                <td>{fmtDuration(c.startedAt, c.endedAt ?? c.lastMessageAt)}</td>
                <td className="tabular-nums">{c.messageCount}</td>
                <td><StatusBadge status={c.status} /></td>
                <td>{c.endReason ? humanize(c.endReason) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2 className="border-b border-slate-200 px-5 py-3 font-medium">Activity</h2>
        <ul className="divide-y divide-slate-100">
          {mr.events.map((e) => (
            <li key={e.id} className="flex items-start justify-between gap-4 px-5 py-3 text-sm">
              <div>
                <EventBadge type={e.eventType} />
                {e.note && <span className="ml-2 text-slate-600">{e.note}</span>}
              </div>
              <span className="shrink-0 text-xs text-slate-500">{fmtDateTime(e.createdAt)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
