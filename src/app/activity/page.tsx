import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { ACTORS, EVENT_TYPES } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { fmtDateTime, humanize } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { EventBadge } from "@/components/badges";

export default async function ActivityPage({ searchParams }: PageProps<"/activity">) {
  const sp = await searchParams;
  const eventType = typeof sp.eventType === "string" ? sp.eventType : "";
  const actor = typeof sp.actor === "string" ? sp.actor : "";

  const where: Prisma.ActivityEventWhereInput = {};
  if (eventType) where.eventType = eventType;
  if (actor) where.actor = actor;

  const events = await prisma.activityEvent.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: { mr: true },
    take: 500,
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Activity log</h1>
        <p className="mt-1 text-sm text-slate-500">One row per event: who acted, what happened, and the state change.</p>
      </div>

      <form className="flex flex-wrap gap-2">
        <select name="eventType" defaultValue={eventType} className="input w-56">
          <option value="">All events</option>
          {EVENT_TYPES.map((t) => <option key={t} value={t}>{humanize(t)}</option>)}
        </select>
        <select name="actor" defaultValue={actor} className="input w-44">
          <option value="">All actors</option>
          {ACTORS.map((a) => <option key={a} value={a}>{humanize(a)}</option>)}
        </select>
        <button className="btn btn-secondary">Filter</button>
      </form>

      <div className="card overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>Time</th>
              <th>Event</th>
              <th>MR</th>
              <th>Actor</th>
              <th>State</th>
              <th>Note</th>
              <th>Link</th>
            </tr>
          </thead>
          <tbody>
            {events.length === 0 && (
              <tr><td colSpan={7} className="py-10 text-center text-slate-500">No events</td></tr>
            )}
            {events.map((e) => (
              <tr key={e.id}>
                <td className="text-xs whitespace-nowrap text-slate-500">{fmtDateTime(e.createdAt)}</td>
                <td><EventBadge type={e.eventType} /></td>
                <td>
                  {e.mr ? (
                    <Link href={`/mrs/${e.mr.id}`} className="text-emerald-700 hover:underline">
                      {e.mr.name ?? formatPhone(e.mr.phone)}
                    </Link>
                  ) : "—"}
                </td>
                <td>{humanize(e.actor)}</td>
                <td className="text-xs whitespace-nowrap">
                  {e.oldState || e.newState ? `${e.oldState ?? "—"} → ${e.newState ?? "—"}` : "—"}
                </td>
                <td className="max-w-xs text-slate-600">{e.note ?? "—"}</td>
                <td className="text-xs">
                  {e.conversationId && (
                    <Link href={`/conversations/${e.conversationId}`} className="text-emerald-700 hover:underline">
                      Conversation
                    </Link>
                  )}
                  {e.requestRef && <div>{e.requestRef}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
