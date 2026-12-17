import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { ActiveBadge, Badge } from "@/components/badges";

export default async function MRsPage({ searchParams }: PageProps<"/mrs">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const status = typeof sp.status === "string" ? sp.status : "";

  const where: Prisma.MRWhereInput = {};
  if (q) {
    const digits = q.replace(/\D/g, "");
    where.OR = [
      { name: { contains: q } },
      { company: { contains: q } },
      { territory: { contains: q } },
      ...(digits ? [{ phone: { contains: digits } }] : []),
    ];
  }
  if (status === "active") where.isActive = true;
  if (status === "inactive") where.isActive = false;

  const mrs = await prisma.mR.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { conversations: true } } },
    take: 200,
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Medical Representatives</h1>
        <Link href="/mrs/new" className="btn btn-primary">+ Add MR</Link>
      </div>

      <form className="flex flex-wrap gap-2">
        <input name="q" defaultValue={q} placeholder="Search name, company, phone, territory" className="input max-w-sm" />
        <select name="status" defaultValue={status} className="input w-40">
          <option value="">All</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
        <button className="btn btn-secondary">Filter</button>
      </form>

      <div className="card overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>WhatsApp</th>
              <th>Company</th>
              <th>Territory</th>
              <th>Conversations</th>
              <th>Status</th>
              <th>Added</th>
            </tr>
          </thead>
          <tbody>
            {mrs.length === 0 && (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-500">No MRs found</td>
              </tr>
            )}
            {mrs.map((m) => (
              <tr key={m.id}>
                <td>
                  <Link href={`/mrs/${m.id}`} className="font-medium text-emerald-700 hover:underline">
                    {m.name ?? <span className="text-slate-400 italic">Unknown</span>}
                  </Link>
                  {m.source === "BOT" && <span className="ml-2"><Badge color="amber">Auto-added</Badge></span>}
                </td>
                <td className="font-mono text-xs">{formatPhone(m.phone)}</td>
                <td>{m.company ?? "—"}</td>
                <td>{m.territory ?? "—"}</td>
                <td className="tabular-nums">{m._count.conversations}</td>
                <td><ActiveBadge active={m.isActive} /></td>
                <td className="text-xs text-slate-500">{fmtDateTime(m.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
