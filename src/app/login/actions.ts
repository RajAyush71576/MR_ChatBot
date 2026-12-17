"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { checkPassword, createSessionToken, SESSION_COOKIE } from "@/lib/auth";
import type { FormState } from "@/app/actions";

export async function loginAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const password = (fd.get("password") as string | null) ?? "";
  const next = (fd.get("next") as string | null) || "/";
  if (!process.env.DASHBOARD_PASSWORD) return { error: "DASHBOARD_PASSWORD is not configured on the server" };
  if (!checkPassword(password)) return { error: "Incorrect password" };
  const store = await cookies();
  store.set(SESSION_COOKIE, createSessionToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  redirect(next);
}

export async function logoutAction() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
  redirect("/login");
}
