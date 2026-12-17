import Link from "next/link";
import { notFound } from "next/navigation";
import {
  addSlotsAction,
  deleteSlotAction,
  setDoctorActiveAction,
  updateDoctorAction,
  updateSlotCapacityAction,
} from "@/app/visit-actions";
import { prisma } from "@/lib/db";
import { formatPhone } from "@/lib/phone";
import { addDays, dayKey, fmtClock, fmtDay } from "@/lib/time";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ActiveBadge } from "@/components/badges";

export default async function DoctorPage({ params, searchParams }: PageProps<"/doctors/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const showPast = sp.past === "1";
  const now = new Date();

  const doctor = await prisma.doctor.findUnique({
    where: { id },
    include: {
      slots: {
        where: showPast ? {} : { startAt: { gte: new Date(now.getTime() - 12 * 3_600_000) } },
        orderBy: { startAt: "asc" },
        take: 300,
      },
    },
  });
  if (!doctor) notFound();

  const byDay = new Map<string, typeof doctor.slots>();
  for (const s of doctor.slots) {
    const k = dayKey(s.startAt);
    byDay.set(k, [...(byDay.get(k) ?? []), s]);
  }
  const tomorrow = addDays(dayKey(now), 1);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/doctors" className="text-sm text-slate-500 hover:underline">← Doctors</Link>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">{doctor.name}</h1>
          <ActiveBadge active={doctor.isActive} />
          <form action={setDoctorActiveAction.bind(null, doctor.id, !doctor.isActive)}>
            <button className="btn btn-secondary">{doctor.isActive ? "Deactivate" : "Activate"}</button>
          </form>
        </div>
        <p className="mt-1 text-sm text-slate-500">
          {doctor.department ?? "No department"} · {doctor.phone ? formatPhone(doctor.phone) : "no WhatsApp number (no FYI messages)"}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="card lg:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
            <h2 className="font-medium">Slot sheet</h2>
            <Link href={showPast ? `/doctors/${id}` : `/doctors/${id}?past=1`} className="text-sm text-emerald-700 hover:underline">
              {showPast ? "Hide past" : "Show past"}
            </Link>
          </div>
          {byDay.size === 0 && <p className="px-5 py-10 text-center text-sm text-slate-500">No slots. Add some on the right.</p>}
          <div className="divide-y divide-slate-100">
            {[...byDay].map(([day, slots]) => (
              <div key={day} className="px-5 py-3">
                <div className="mb-2 text-sm font-medium">{fmtDay(day)}</div>
                <table className="w-full text-sm">
                  <tbody>
                    {slots.map((s) => (
                      <tr key={s.id} className="border-t border-slate-100 first:border-0">
                        <td className="w-24 py-1.5 font-mono text-xs">{fmtClock(s.startAt)}</td>
                        <td className="w-28 py-1.5 text-xs">
                          <span className={s.booked >= s.capacity ? "text-red-600" : "text-emerald-700"}>
                            {s.booked}/{s.capacity} booked{s.booked >= s.capacity && " (full)"}
                          </span>
                        </td>
                        <td className="py-1.5 text-right">
                          <div className="flex justify-end gap-2">
                            <form action={updateSlotCapacityAction.bind(null, s.id)} className="flex gap-1">
                              <input name="capacity" type="number" min={Math.max(s.booked, 1)} defaultValue={s.capacity} className="input w-16 py-1 text-xs" />
                              <button className="btn btn-secondary px-2 py-1 text-xs">Set</button>
                            </form>
                            {s.booked === 0 && (
                              <form action={deleteSlotAction.bind(null, s.id)}>
                                <button className="btn btn-danger px-2 py-1 text-xs">Delete</button>
                              </form>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </section>

        <aside className="space-y-6">
          <section className="card p-5">
            <h2 className="mb-3 font-medium">Add slots</h2>
            <ActionForm action={addSlotsAction.bind(null, doctor.id)} className="space-y-3" okText="Slots added" reset={false}>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label" htmlFor="from">From date</label>
                  <input id="from" name="from" type="date" defaultValue={tomorrow} className="input" required />
                </div>
                <div>
                  <label className="label" htmlFor="days">For days</label>
                  <input id="days" name="days" type="number" min={1} max={60} defaultValue={5} className="input" required />
                </div>
                <div>
                  <label className="label" htmlFor="start">First slot</label>
                  <input id="start" name="start" type="time" defaultValue="15:00" className="input" required />
                </div>
                <div>
                  <label className="label" htmlFor="count">Slots per day</label>
                  <input id="count" name="count" type="number" min={1} max={40} defaultValue={4} className="input" required />
                </div>
                <div>
                  <label className="label" htmlFor="interval">Minutes each</label>
                  <input id="interval" name="interval" type="number" min={5} max={240} defaultValue={30} className="input" required />
                </div>
                <div>
                  <label className="label" htmlFor="capacity">Reps per slot</label>
                  <input id="capacity" name="capacity" type="number" min={1} max={50} defaultValue={1} className="input" required />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="skipSundays" defaultChecked /> Skip Sundays
              </label>
              <SubmitButton>Add slots</SubmitButton>
            </ActionForm>
          </section>

          <section className="card p-5">
            <h2 className="mb-3 font-medium">Edit doctor</h2>
            <ActionForm action={updateDoctorAction.bind(null, doctor.id)} className="space-y-3" reset={false}>
              <input name="name" defaultValue={doctor.name} className="input" required />
              <input name="department" defaultValue={doctor.department ?? ""} placeholder="Department" className="input" />
              <input name="phone" defaultValue={doctor.phone ?? ""} placeholder="WhatsApp number" className="input" />
              <SubmitButton>Save</SubmitButton>
            </ActionForm>
          </section>
        </aside>
      </div>
    </div>
  );
}
