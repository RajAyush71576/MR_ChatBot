import { createStaffAction, setStaffActiveAction } from "@/app/visit-actions";
import { prisma } from "@/lib/db";
import { fmtDateTime, humanize } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ActiveBadge, Badge } from "@/components/badges";

export default async function StaffPage() {
  const staff = await prisma.staff.findMany({
    orderBy: [{ role: "asc" }, { name: "asc" }],
    include: { messages: { orderBy: { createdAt: "desc" }, take: 1, where: { direction: "IN" } } },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Staff</h1>
        <p className="mt-1 text-sm text-slate-500">
          Every active coordinator gets new requests (that covers deputies too).
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="card overflow-x-auto lg:col-span-2">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>WhatsApp</th>
                <th>Last message to bot</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {staff.length === 0 && (
                <tr><td colSpan={6} className="py-10 text-center text-slate-500">No staff yet. Add at least one coordinator.</td></tr>
              )}
              {staff.map((s) => (
                <tr key={s.id}>
                  <td className="font-medium">{s.name}</td>
                  <td><Badge color="violet">{humanize(s.role)}</Badge></td>
                  <td className="font-mono text-xs">{formatPhone(s.phone)}</td>
                  <td className="text-xs text-slate-500">{fmtDateTime(s.messages[0]?.createdAt)}</td>
                  <td><ActiveBadge active={s.isActive} /></td>
                  <td>
                    <form action={setStaffActiveAction.bind(null, s.id, !s.isActive)}>
                      <button className="btn btn-secondary px-2 py-1 text-xs">{s.isActive ? "Deactivate" : "Activate"}</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <aside className="space-y-6">
          <section className="card p-5">
            <h2 className="mb-3 font-medium">Add staff</h2>
            <ActionForm action={createStaffAction} className="space-y-3" okText="Added">
              <input name="name" placeholder="Name" className="input" required />
              <input name="phone" placeholder="WhatsApp number" className="input" required />
              <input type="hidden" name="role" value="COORDINATOR" />
              <SubmitButton>Add Purchase Coordinator</SubmitButton>
            </ActionForm>
          </section>
          <section className="card p-5 text-xs text-slate-600">
            <p className="font-medium text-slate-800">WhatsApp rules to know</p>
            <ul className="mt-2 list-disc space-y-1 pl-4">
              <li>On a test number, every staff phone must be in the allowed recipients list (API Setup → To).</li>
              <li>The bot can only send free text to someone who messaged it in the last 24h. Ask staff to send &quot;hi&quot; to the bot first; &quot;Last message to bot&quot; shows it.</li>
              <li>One phone can be both a rep and a coordinator for testing: Approve / Reject buttons and staff commands go to the staff side.</li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
