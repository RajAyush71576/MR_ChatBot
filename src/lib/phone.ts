/**
 * Normalise a phone number to digits-only with country code, which is the
 * format WhatsApp Cloud API uses in `from` / `wa_id` (e.g. 919876543210).
 * Returns null if the input can't be a valid number.
 */
export function normalizePhone(input: string): string | null {
  let digits = input.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 10) {
    digits = (process.env.DEFAULT_COUNTRY_CODE ?? "91") + digits;
  }
  if (digits.length < 11 || digits.length > 15) return null;
  return digits;
}

export function formatPhone(phone: string): string {
  return phone.startsWith("91") && phone.length === 12
    ? `+91 ${phone.slice(2, 7)} ${phone.slice(7)}`
    : `+${phone}`;
}
