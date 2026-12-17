/**
 * Date helpers in India time (UTC+05:30, no DST). Day keys are
 * "YYYY-MM-DD" strings in IST; stored timestamps are plain Dates.
 */

const OFFSET_MS = 330 * 60_000;
export const TIME_ZONE = "Asia/Kolkata";
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

const wall = (d: Date) => new Date(d.getTime() + OFFSET_MS);
const pad = (n: number) => String(n).padStart(2, "0");

/** IST wall-clock time → Date */
export function istDate(y: number, m: number, d: number, h = 0, min = 0) {
  return new Date(Date.UTC(y, m - 1, d, h, min) - OFFSET_MS);
}

export function dayKey(d: Date) {
  const w = wall(d);
  return `${w.getUTCFullYear()}-${pad(w.getUTCMonth() + 1)}-${pad(w.getUTCDate())}`;
}

export function dayStart(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return istDate(y, m, d);
}

export const dayEnd = (key: string) => new Date(dayStart(key).getTime() + DAY);
export const addDays = (key: string, n: number) => dayKey(new Date(dayStart(key).getTime() + n * DAY + HOUR));
/** 0 = Sunday */
export const weekday = (key: string) => wall(dayStart(key)).getUTCDay();

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: TIME_ZONE, ...opts });
const dayFmt = fmt({ weekday: "short", day: "2-digit", month: "short" });
const timeFmt = fmt({ hour: "numeric", minute: "2-digit", hour12: true });

/** "Thu 02 Oct" */
export const fmtDay = (key: string) => dayFmt.format(new Date(dayStart(key).getTime() + 12 * HOUR)).replace(",", "");
/** "3:00 pm" */
export const fmtClock = (d: Date) => timeFmt.format(d).replace(/\s?(am|pm)/i, (_, p: string) => ` ${p.toUpperCase()}`);
/** "Thu 02 Oct, 3:00 PM" */
export const fmtSlot = (d: Date) => `${fmtDay(dayKey(d))}, ${fmtClock(d)}`;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function validKey(y: number, m: number, d: number) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const key = `${y}-${pad(m)}-${pad(d)}`;
  return dayKey(dayStart(key)) === key ? key : null;
}

/**
 * Understand what a rep types as a date: "today", "tomorrow", "2026-10-02",
 * "2/10", "02-10-2026", "2 Oct", "Oct 2". Day/month order (India).
 * A date without a year that has already passed means next year.
 */
export function parseDayInput(input: string, now = new Date()): string | null {
  const t = input.trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, "$1");
  const today = dayKey(now);
  if (t === "today") return today;
  if (t === "tomorrow" || t === "tmrw") return addDays(today, 1);

  const [cy] = today.split("-").map(Number);
  const withYear = (d: number, m: number, y?: number) => {
    if (y !== undefined) return validKey(y < 100 ? 2000 + y : y, m, d);
    const k = validKey(cy, m, d);
    return k && k < today ? validKey(cy + 1, m, d) : k;
  };

  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return validKey(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/);
  if (m) return withYear(+m[1], +m[2], m[3] ? +m[3] : undefined);
  m = t.match(/^(\d{1,2})\s*([a-z]{3})[a-z]*,?\s*(\d{4})?$/);
  if (m && MONTHS.includes(m[2])) return withYear(+m[1], MONTHS.indexOf(m[2]) + 1, m[3] ? +m[3] : undefined);
  m = t.match(/^([a-z]{3})[a-z]*\s*(\d{1,2}),?\s*(\d{4})?$/);
  if (m && MONTHS.includes(m[1])) return withYear(+m[2], MONTHS.indexOf(m[1]) + 1, m[3] ? +m[3] : undefined);
  return null;
}

/**
 * Understand what the PC types for a time: "3:30 PM", "3pm", "15:30", "0930".
 * Returns {h, m} in 24h, or null.
 */
export function parseTimeInput(input: string): { h: number; m: number } | null {
  const t = input.trim().toLowerCase().replace(/\s+/g, "");
  let m = t.match(/^(\d{1,2}):?(\d{2})?(am|pm)$/);
  if (m) {
    let h = +m[1];
    const min = m[2] ? +m[2] : 0;
    if (h < 1 || h > 12 || min > 59) return null;
    if (m[3] === "pm" && h !== 12) h += 12;
    if (m[3] === "am" && h === 12) h = 0;
    return { h, m: min };
  }
  m = t.match(/^(\d{1,2}):(\d{2})$/);
  if (m) {
    const h = +m[1];
    const min = +m[2];
    if (h > 23 || min > 59) return null;
    return { h, m: min };
  }
  return null;
}

// ---------- working hours (Q2: the 4-hour window counts working hours only) ----------

function workConfig() {
  const days = (process.env.WORK_DAYS ?? "1,2,3,4,5,6").split(",").map((d) => Number(d.trim()));
  const hm = (v: string | undefined, dflt: string) => (v || dflt).split(":").map(Number);
  return { days: new Set(days), start: hm(process.env.WORK_START, "09:00"), end: hm(process.env.WORK_END, "18:00") };
}

/** Milliseconds of working time between two instants. */
export function workingMsBetween(from: Date, to: Date) {
  if (to <= from) return 0;
  const { days, start, end } = workConfig();
  let total = 0;
  let key = dayKey(from);
  const last = dayKey(to);
  for (let i = 0; i < 400 && key <= last; i++, key = addDays(key, 1)) {
    if (!days.has(weekday(key))) continue;
    const [y, mo, d] = key.split("-").map(Number);
    const ws = istDate(y, mo, d, start[0], start[1] ?? 0).getTime();
    const we = istDate(y, mo, d, end[0], end[1] ?? 0).getTime();
    const s = Math.max(ws, from.getTime());
    const e = Math.min(we, to.getTime());
    if (e > s) total += e - s;
  }
  return total;
}
