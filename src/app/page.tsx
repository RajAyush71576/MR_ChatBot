import Link from "next/link";
import { connection } from "next/server";
import { prisma } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { Badge, EventBadge, StatusBadge } from "@/components/badges";
import { isWhatsAppConfigured } from "@/lib/whatsapp";
import { dayEnd, dayKey, dayStart } from "@/lib/time";

export default async function Dashboard() {
  await connection();
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const today = dayKey(new Date());
  const [mrs, activeMrs, openConvs, convsToday, msgsToday, recentConvs, recentEvents, awaiting, escalated, visitsToday] =
    await Promise.all([
      prisma.mR.count(),
      prisma.mR.count({ where: { isActive: true } }),
      prisma.conversation.count({ where: { status: "OPEN" } }),
      prisma.conversation.count({ where: { startedAt: { gte: startOfDay } } }),
      prisma.message.count({ where: { createdAt: { gte: startOfDay } } }),
      prisma.conversation.findMany({
        orderBy: { lastMessageAt: "desc" },
        take: 8,
        include: { mr: true },
      }),
      prisma.activityEvent.findMany({
        orderBy: { createdAt: "desc" },
        take: 10,
        include: { mr: true },
      }),
      prisma.visitRequest.count({ where: { requestStatus: { in: ["SUBMITTED", "OPTIONS_SENT", "AWAITING_PC_APPROVAL"] } } }),
      prisma.visitRequest.count({ where: { requestStatus: "ESCALATED" } }),
      prisma.appointment.count({
        where: { appointmentStatus: "CONFIRMED", selectedOption: { scheduledAt: { gte: dayStart(today), lt: dayEnd(today) } } },
      }),
    ]);

  const stats = [
    { label: "Waiting for coordinator", value: awaiting, sub: escalated ? `${escalated} escalated` : undefined, href: "/requests?status=open" },
    { label: "Visits today", value: visitsToday, href: "/requests" },
    { label: "Registered MRs", value: mrs, sub: `${activeMrs} active` },
    { label: "Open conversations", value: openConvs, href: "/conversations?status=OPEN" },
    { label: "Conversations today", value: convsToday },
    { label: "Messages today", value: msgsToday },
  ];

  return (
    <div className="space-y-8">
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        {isWhatsAppConfigured() ? (
          <Badge color="green">WhatsApp connected</Badge>
        ) : (
          <Badge color="amber">WhatsApp not configured</Badge>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {stats.map((s) => (
          <Link key={s.label} href={s.href ?? "#"} className="card p-5 hover:border-emerald-300">
            <div className="text-sm text-slate-500">{s.label}</div>
            <div className="mt-1 text-3xl font-semibold tabular-nums">{s.value}</div>
            {s.sub && <div className="mt-1 text-xs text-slate-500">{s.sub}</div>}
          </Link>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
            <h2 className="font-medium">Latest conversations</h2>
            <Link href="/conversations" className="text-sm text-emerald-700 hover:underline">View all</Link>
          </div>
          <ul className="divide-y divide-slate-100">
            {recentConvs.length === 0 && <li className="px-5 py-8 text-center text-sm text-slate-500">No conversations yet</li>}
            {recentConvs.map((c) => (
              <li key={c.id}>
                <Link href={`/conversations/${c.id}`} className="flex items-center justify-between px-5 py-3 hover:bg-slate-50">
                  <div>
                    <div className="text-sm font-medium">{c.mr.name ?? formatPhone(c.mr.phone)}</div>
                    <div className="text-xs text-slate-500">
                      {c.messageCount} messages · last {fmtDateTime(c.lastMessageAt)}
                    </div>
                  </div>
                  <StatusBadge status={c.status} />
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
            <h2 className="font-medium">Recent activity</h2>
            <Link href="/activity" className="text-sm text-emerald-700 hover:underline">View all</Link>
          </div>
          <ul className="divide-y divide-slate-100">
            {recentEvents.length === 0 && <li className="px-5 py-8 text-center text-sm text-slate-500">No activity yet</li>}
            {recentEvents.map((e) => (
              <li key={e.id} className="flex items-start justify-between gap-4 px-5 py-3">
                <div className="min-w-0">
                  <EventBadge type={e.eventType} />
                  <div className="mt-1 truncate text-sm text-slate-700">
                    {e.mr ? (e.mr.name ?? formatPhone(e.mr.phone)) : "—"}
                    {e.note && <span className="text-slate-500"> · {e.note}</span>}
                  </div>
                </div>
                <div className="shrink-0 text-xs text-slate-500">{fmtDateTime(e.createdAt)}</div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
