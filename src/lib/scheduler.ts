import { runScheduledJobs } from "./services/visit";

/**
 * Runs the timed rules (reminders, escalations, post-visit questions,
 * no-shows) once a minute inside the server process. Started from
 * src/instrumentation.ts. Set BOT_SCHEDULER=false to turn it off and call
 * POST /api/cron/tick from an external cron instead.
 */

const g = globalThis as unknown as { __mrBotScheduler?: NodeJS.Timeout };
let running = false;

export async function tick() {
  if (running) return null;
  running = true;
  try {
    const counts = await runScheduledJobs();
    const busy = Object.entries(counts).filter(([, n]) => n > 0);
    if (busy.length) console.log("[scheduler]", Object.fromEntries(busy));
    return counts;
  } catch (err) {
    console.error("[scheduler] tick failed", err);
    return null;
  } finally {
    running = false;
  }
}

export function startScheduler(intervalMs = 60_000) {
  if (g.__mrBotScheduler) return;
  g.__mrBotScheduler = setInterval(tick, intervalMs);
  console.log(`[scheduler] started (every ${intervalMs / 1000}s)`);
}
