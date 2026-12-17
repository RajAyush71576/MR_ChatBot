import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api";
import { prisma } from "@/lib/db";
import { NotFoundError, updateMR } from "@/lib/services/mr";
import { mrUpdateSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string }> };

// GET /api/mrs/:id  (includes the 20 most recent conversations)
export const GET = apiRoute<Ctx>(async (_req, { params }) => {
  const { id } = await params;
  const mr = await prisma.mR.findUnique({
    where: { id },
    include: { conversations: { orderBy: { startedAt: "desc" }, take: 20 } },
  });
  if (!mr) throw new NotFoundError("MR not found");
  return NextResponse.json(mr);
});

// PATCH /api/mrs/:id  (MRs are never deleted; set isActive=false instead)
export const PATCH = apiRoute<Ctx>(async (req, { params }) => {
  const { id } = await params;
  const input = mrUpdateSchema.parse(await req.json());
  const mr = await updateMR(id, input, "SYSTEM");
  return NextResponse.json(mr);
});
