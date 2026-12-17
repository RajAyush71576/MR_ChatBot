import Link from "next/link";
import { connection } from "next/server";
import { createDoctorAction } from "@/app/visit-actions";
import { prisma } from "@/lib/db";
import { formatPhone } from "@/lib/phone";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ActiveBadge } from "@/components/badges";

export default async function DoctorsPage() {
  await connection();
  const now = new Date();
  const doctors = await prisma.doctor.findMany({
    orderBy: { name: "asc" },
    include: { slots: { where: { startAt: { gte: now } } } },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Doctors &amp; slot sheet</h1>
        <p className="mt-1 text-sm text-slate-500">
          Your own optional record of doctor availability — appointment options sent to MRs are entered freeform per request, not tied to this sheet.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="card overflow-x-auto lg:col-span-2">
          <table className="table">
            <thead>
              <tr>
                <th>Doctor</th>
                <th>Department</th>
                <th>WhatsApp (FYI)</th>
                <th>Upcoming slots</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {doctors.length === 0 && (
                <tr><td colSpan={5} className="py-10 text-center text-slate-500">No doctors yet. Add one to get started.</td></tr>
              )}
              {doctors.map((d) => {
                const free = d.slots.reduce((n, s) => n + Math.max(s.capacity - s.booked, 0), 0);
                return (
                  <tr key={d.id}>
                    <td>
                      <Link href={`/doctors/${d.id}`} className="font-medium text-emerald-700 hover:underline">{d.name}</Link>
                    </td>
                    <td>{d.department ?? "—"}</td>
                    <td className="font-mono text-xs">{d.phone ? formatPhone(d.phone) : "—"}</td>
                    <td className="text-xs">
                      {d.slots.length} slots · <span className={free ? "text-emerald-700" : "text-red-600"}>{free} places free</span>
                    </td>
                    <td><ActiveBadge active={d.isActive} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <section className="card p-5">
          <h2 className="mb-3 font-medium">Add doctor</h2>
          <ActionForm action={createDoctorAction} className="space-y-3" okText="Doctor added">
            <div>
              <label className="label" htmlFor="name">Name <span className="text-red-500">*</span></label>
              <input id="name" name="name" placeholder="Dr. Anil Mehta" className="input" required />
            </div>
            <div>
              <label className="label" htmlFor="department">Department</label>
              <input id="department" name="department" placeholder="Cardiology" className="input" />
            </div>
            <div>
              <label className="label" htmlFor="phone">WhatsApp number</label>
              <input id="phone" name="phone" placeholder="Optional: gets the FYI message" className="input" />
            </div>
            <SubmitButton>Add doctor</SubmitButton>
          </ActionForm>
        </section>
      </div>
    </div>
  );
}
