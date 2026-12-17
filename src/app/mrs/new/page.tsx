import Link from "next/link";
import { createMRAction } from "@/app/actions";
import { MRForm } from "@/components/mr-form";

export default function NewMRPage() {
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <Link href="/mrs" className="text-sm text-slate-500 hover:underline">← MRs</Link>
        <h1 className="mt-1 text-2xl font-semibold">Add MR</h1>
      </div>
      <div className="card p-6">
        <MRForm action={createMRAction} submitLabel="Create MR" />
      </div>
    </div>
  );
}
