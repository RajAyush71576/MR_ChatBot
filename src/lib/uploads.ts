import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Visiting-card images are saved to disk under a gitignored uploads/
 * directory (not public/) — they contain PII and must only be served
 * through the authenticated /api/uploads route.
 */

const ROOT = path.join(process.cwd(), "uploads");

function safeJoin(relative: string) {
  const full = path.join(ROOT, relative);
  if (!full.startsWith(ROOT)) throw new Error("Invalid upload path");
  return full;
}

export async function saveVisitingCard(mrId: string, buffer: Buffer, ext = "jpg") {
  const relative = path.join("visiting-cards", mrId, `${Date.now()}.${ext}`);
  const full = safeJoin(relative);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, buffer);
  return relative.replace(/\\/g, "/");
}

export async function readUpload(relative: string) {
  return readFile(safeJoin(relative));
}
