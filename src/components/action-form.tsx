"use client";

import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/app/actions";

/** A form bound to a server action that returns FormState; shows errors and resets on success. */
export function ActionForm({
  action,
  children,
  className,
  okText = "Saved",
  reset = true,
}: {
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  children: React.ReactNode;
  className?: string;
  okText?: string;
  reset?: boolean;
}) {
  const [state, formAction] = useActionState(action, {});
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok && reset) ref.current?.reset();
  }, [state, reset]);

  return (
    <form ref={ref} action={formAction} className={className}>
      {children}
      {(state.error || state.ok) && (
        <p className={`text-xs ${state.error ? "text-red-600" : "text-emerald-700"}`}>{state.error ?? okText}</p>
      )}
    </form>
  );
}

export function SubmitButton({ children, className = "btn btn-primary" }: { children: React.ReactNode; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={className}>
      {pending ? "…" : children}
    </button>
  );
}

/** A single button that runs a server action and shows its error inline. */
export function ActionButton({
  action,
  children,
  className = "btn btn-secondary",
  confirm,
}: {
  action: () => Promise<FormState>;
  children: React.ReactNode;
  className?: string;
  confirm?: string;
}) {
  const [state, formAction] = useActionState(async () => action(), {});
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
      className="inline-flex flex-col gap-1"
    >
      <SubmitButton className={className}>{children}</SubmitButton>
      {state.error && <span className="max-w-xs text-xs text-red-600">{state.error}</span>}
    </form>
  );
}
