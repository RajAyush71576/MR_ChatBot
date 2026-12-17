"use client";

import { useActionState, useEffect, useRef } from "react";
import { sendWhatsAppAction } from "@/app/actions";

/** Send a real WhatsApp message to the MR from the dashboard. */
export function ReplyForm({ phone }: { phone: string }) {
  const [state, action, pending] = useActionState(sendWhatsAppAction.bind(null, phone), {});
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (state.ok && ref.current) ref.current.value = "";
  }, [state]);

  return (
    <form action={action} className="space-y-2">
      <div className="flex gap-2">
        <input ref={ref} name="body" placeholder="Reply via WhatsApp…" className="input" required />
        <button type="submit" disabled={pending} className="btn btn-primary shrink-0">
          {pending ? "Sending…" : "Send"}
        </button>
      </div>
      {state.error && <p className="text-xs text-red-600">{state.error}</p>}
      <p className="text-xs text-slate-500">
        Free-form replies only work within 24h of the MR&apos;s last message (WhatsApp rule).
      </p>
    </form>
  );
}
