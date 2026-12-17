export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.BOT_SCHEDULER !== "false") {
    const { startScheduler } = await import("./lib/scheduler");
    startScheduler();
  }
}
