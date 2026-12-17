import Link from "next/link";
import { notFound } from "next/navigation";
import { endConversationAction } from "@/app/actions";
import { END_REASONS } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtDuration, fmtTime, humanize } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { Badge, EventBadge, StatusBadge } from "@/components/badges";
import { ReplyForm } from "@/components/reply-form";
import { SimulateForm } from "@/components/simulate-form";
import { isWhatsAppConfigured } from "@/lib/whatsapp";

type TimelineItem =
  | { kind: "message"; at: Date; id: string; direction: string; actor: string; type: string; body: string; deliveryStatus: string | null }
  | { kind: "event"; at: Date; id: string; eventType: string; note: string | null };

// On equal timestamps: "started" before messages, "ended" after them.
const tieRank = (i: TimelineItem) =>
  i.kind === "message" ? 1 : i.eventType === "CONVERSATION_ENDED" ? 2 : 0;

export default async function ConversationPage({ params }: PageProps<"/conversations/[id]">) {
  const { id } = await params;
  const conv = await prisma.conversation.findUnique({
    where: { id },
    include: {
      mr: true,
      messages: { orderBy: { createdAt: "asc" } },
      events: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!conv) notFound();

  // Messages and lifecycle events interleaved in time order = the full log.
  const timeline: TimelineItem[] = [
    ...conv.messages.map((m) => ({ kind: "message" as const, at: m.createdAt, ...m })),
    ...conv.events.map((e) => ({ kind: "event" as const, at: e.createdAt, ...e })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime() || tieRank(a) - tieRank(b));

  const inbound = conv.messages.filter((m) => m.direction === "IN").length;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/conversations" className="text-sm text-slate-500 hover:underline">← Conversations</Link>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">
            <Link href={`/mrs/${conv.mr.id}`} className="hover:underline">
              {conv.mr.name ?? formatPhone(conv.mr.phone)}
            </Link>
          </h1>
          <StatusBadge status={conv.status} />
          {conv.requestRef && <Badge color="blue">{conv.requestRef}</Badge>}
        </div>
        <p className="mt-1 font-mono text-xs text-slate-500">{conv.id}</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="card flex flex-col lg:col-span-2">
          <h2 className="border-b border-slate-200 px-5 py-3 font-medium">Transcript</h2>
          <div className="flex-1 space-y-3 bg-[#efeae2] p-5">
            {timeline.map((item) =>
              item.kind === "event" ? (
                <div key={item.id} className="flex justify-center">
                  <span className="rounded-md bg-white/80 px-3 py-1 text-xs text-slate-600 shadow-sm">
                    {humanize(item.eventType)}
                    {item.note && ` · ${item.note}`} · {fmtDateTime(item.at)}
                  </span>
                </div>
              ) : (
                <div key={item.id} className={`flex ${item.direction === "IN" ? "justify-start" : "justify-end"}`}>
                  <div
                    className={`max-w-[75%] rounded-lg px-3 py-2 text-sm shadow-sm ${
                      item.direction === "IN" ? "bg-white" : "bg-[#d9fdd3]"
                    }`}
                  >
                    <div className="mb-0.5 flex gap-2 text-[11px] font-medium text-slate-500">
                      {humanize(item.actor)}
                      {item.type !== "TEXT" && <span className="uppercase">· {item.type}</span>}
                    </div>
                    <div className="break-words whitespace-pre-wrap">{item.body}</div>
                    <div className="mt-1 text-right text-[10px] text-slate-500">
                      {fmtTime(item.at)}
                      {item.deliveryStatus && ` · ${humanize(item.deliveryStatus)}`}
                    </div>
                  </div>
                </div>
              ),
            )}
          </div>
          <div className="space-y-3 border-t border-slate-200 p-4">
            {isWhatsAppConfigured() && <ReplyForm phone={conv.mr.phone} />}
            {conv.status === "OPEN" && (
              <details>
                <summary className="cursor-pointer text-xs text-slate-500">Log a test message (no WhatsApp)</summary>
                <div className="mt-2">
                  <SimulateForm phone={conv.mr.phone} />
                </div>
              </details>
            )}
          </div>
        </section>

        <aside className="space-y-6">
          <section className="card p-5 text-sm">
            <h2 className="mb-3 font-medium">Summary</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
              <dt className="text-slate-500">MR phone</dt>
              <dd className="font-mono text-xs">{formatPhone(conv.mr.phone)}</dd>
              <dt className="text-slate-500">Company</dt>
              <dd>{conv.mr.company ?? "—"}</dd>
              <dt className="text-slate-500">Channel</dt>
              <dd>{humanize(conv.channel)}</dd>
              <dt className="text-slate-500">Started</dt>
              <dd>{fmtDateTime(conv.startedAt)}</dd>
              <dt className="text-slate-500">Last message</dt>
              <dd>{fmtDateTime(conv.lastMessageAt)}</dd>
              <dt className="text-slate-500">Ended</dt>
              <dd>{fmtDateTime(conv.endedAt)}</dd>
              <dt className="text-slate-500">Duration</dt>
              <dd>{fmtDuration(conv.startedAt, conv.endedAt ?? conv.lastMessageAt)}</dd>
              <dt className="text-slate-500">Messages</dt>
              <dd>{conv.messageCount} ({inbound} in, {conv.messageCount - inbound} out)</dd>
              <dt className="text-slate-500">End reason</dt>
              <dd>{conv.endReason ? humanize(conv.endReason) : "—"}</dd>
              {conv.endNote && (
                <>
                  <dt className="text-slate-500">Note</dt>
                  <dd>{conv.endNote}</dd>
                </>
              )}
            </dl>
          </section>

          {conv.status === "OPEN" && (
            <section className="card p-5">
              <h2 className="mb-3 font-medium">End conversation</h2>
              <form action={endConversationAction.bind(null, conv.id)} className="space-y-3">
                <select name="reason" defaultValue="MANUAL" className="input">
                  {END_REASONS.map((r) => (
                    <option key={r} value={r}>{humanize(r)}</option>
                  ))}
                </select>
                <input name="note" placeholder="Note (optional)" className="input" />
                <button className="btn btn-danger w-full">End conversation</button>
              </form>
            </section>
          )}

          <section className="card p-5">
            <h2 className="mb-3 font-medium">Events</h2>
            <ol className="space-y-2 text-sm">
              {conv.events.map((e) => (
                <li key={e.id} className="flex items-start justify-between gap-3">
                  <EventBadge type={e.eventType} />
                  <span className="text-xs text-slate-500">{fmtDateTime(e.createdAt)}</span>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}
