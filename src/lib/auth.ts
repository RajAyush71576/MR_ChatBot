import crypto from "node:crypto";

/**
 * Minimal single-password dashboard auth: one shared DASHBOARD_PASSWORD env
 * var gates the whole dashboard behind a login page and an HMAC-signed
 * session cookie (checked in src/middleware.ts). Proportionate to this
 * project's scope — see SECURITY_AND_AUDIT.md for why per-staff login would
 * be the more complete option, and why that's deferred.
 */

export const SESSION_COOKIE = "mrbot_session";

const secret = () => process.env.SESSION_SECRET || process.env.DASHBOARD_PASSWORD || "";

function sign(value: string) {
  return crypto.createHmac("sha256", secret()).update(value).digest("hex");
}

export function createSessionToken(): string {
  const value = String(Date.now());
  return `${value}.${sign(value)}`;
}

export function verifySessionToken(token: string | undefined | null): boolean {
  if (!token || !secret()) return false;
  const [value, sig] = token.split(".");
  if (!value || !sig) return false;
  const expected = sign(value);
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

/** Timing-safe password check against DASHBOARD_PASSWORD. */
export function checkPassword(password: string): boolean {
  const expected = process.env.DASHBOARD_PASSWORD;
  if (!expected || password.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(password), Buffer.from(expected));
}
