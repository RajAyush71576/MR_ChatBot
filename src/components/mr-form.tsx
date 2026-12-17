"use client";

import { useActionState } from "react";
import type { FormState } from "@/app/actions";

type MRValues = {
  phone?: string;
  name?: string | null;
  company?: string | null;
  companyAddress?: string | null;
  email?: string | null;
  territory?: string | null;
  designation?: string | null;
  employeeId?: string | null;
  division?: string | null;
  altContactPhone?: string | null;
  altContactEmail?: string | null;
  notes?: string | null;
};

const FIELDS: { name: keyof MRValues; label: string; placeholder?: string; required?: boolean; type?: string }[] = [
  { name: "name", label: "Full name", required: true },
  { name: "phone", label: "WhatsApp number", placeholder: "98765 43210 or +91 98765 43210", required: true },
  { name: "company", label: "Company", placeholder: "ABC Pharma" },
  { name: "companyAddress", label: "Company address", placeholder: "From visiting card" },
  { name: "division", label: "Division", placeholder: "Cardiology" },
  { name: "designation", label: "Designation", placeholder: "Area Sales Manager" },
  { name: "email", label: "Email", type: "email" },
  { name: "altContactPhone", label: "Alternate phone", placeholder: "From visiting card" },
  { name: "altContactEmail", label: "Alternate email", type: "email", placeholder: "From visiting card" },
  { name: "employeeId", label: "Employee / org ID", placeholder: "EMP1234" },
  { name: "territory", label: "Territory / HQ" },
];

export function MRForm({
  action,
  initial = {},
  submitLabel,
}: {
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  initial?: MRValues;
  submitLabel: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const err = (k: string) => state.fieldErrors?.[k]?.[0];

  return (
    <form action={formAction} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <div key={f.name}>
            <label className="label" htmlFor={f.name}>
              {f.label} {f.required && <span className="text-red-500">*</span>}
            </label>
            <input
              id={f.name}
              name={f.name}
              type={f.type ?? "text"}
              defaultValue={initial[f.name] ?? ""}
              placeholder={f.placeholder}
              required={f.required}
              className="input"
            />
            {err(f.name) && <p className="mt-1 text-xs text-red-600">{err(f.name)}</p>}
          </div>
        ))}
      </div>
      <div>
        <label className="label" htmlFor="notes">Notes</label>
        <textarea id="notes" name="notes" rows={3} defaultValue={initial.notes ?? ""} className="input" />
      </div>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className="btn btn-primary">
          {pending ? "Saving…" : submitLabel}
        </button>
        {state.ok && <span className="text-sm text-emerald-700">Saved</span>}
        {state.error && <span className="text-sm text-red-600">{state.error}</span>}
      </div>
    </form>
  );
}
