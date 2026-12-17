import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api";
import { runScheduledJobs } from "@/lib/services/visit";

// POST /api/cron/tick  — run reminders, escalations, post-visit questions and
// no-shows now. The built-in scheduler does this every minute; use this from
// an external cron when BOT_SCHEDULER=false.
export const POST = apiRoute(async () => {
  const counts = await runScheduledJobs();
  return NextResponse.json(counts);
});
