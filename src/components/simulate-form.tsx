"use client";

import { useActionState, useEffect, useRef } from "react";
import { simulateMessageAction } from "@/app/actions";

/** Log a test message without WhatsApp. Useful until the bot is connected. */
export function SimulateForm({ phone }: { phone?: string }) {
  const [state, action, pending] = useActionState(simulateMessageAction, {});
  const bodyRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (state.ok && bodyRef.current) bodyRef.current.value = "";
  }, [state]);

  const err = state.fieldErrors?.phone?.[0] ?? state.fieldErrors?.body?.[0];

  return (
    <form action={action} className="space-y-2">
      {phone ? (
        <input type="hidden" name="phone" value={phone} />
      ) : (
        <input name="phone" placeholder="MR WhatsApp number" className="input" required />
      )}
      <div className="flex gap-2">
        <select name="direction" className="input w-36" defaultValue="IN">
          <option value="IN">MR → Bot</option>
          <option value="OUT">Bot → MR</option>
        </select>
        <input ref={bodyRef} name="body" placeholder="Message text" className="input" required />
        <button type="submit" disabled={pending} className="btn btn-secondary shrink-0">
          {pending ? "…" : "Log"}
        </button>
      </div>
      {err && <p className="text-xs text-red-600">{err}</p>}
    </form>
  );
}
