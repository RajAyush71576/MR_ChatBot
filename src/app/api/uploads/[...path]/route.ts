import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { readUpload } from "@/lib/uploads";

/**
 * Serves visiting-card images (and any other upload) only to a signed-in
 * dashboard session — these contain PII and must not be publicly guessable,
 * which is why they live under uploads/ rather than public/.
 */

const CONTENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export async function GET(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  if (!verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { path: segments } = await params;
  const relative = segments.join("/");
  if (relative.includes("..")) return NextResponse.json({ error: "Invalid path" }, { status: 400 });

  try {
    const buffer = await readUpload(relative);
    const ext = relative.split(".").pop()?.toLowerCase() ?? "";
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": CONTENT_TYPES[ext] ?? "application/octet-stream",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}
