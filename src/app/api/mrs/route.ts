import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { apiRoute, pagination } from "@/lib/api";
import { prisma } from "@/lib/db";
import { normalizePhone } from "@/lib/phone";
import { createMR } from "@/lib/services/mr";
import { mrCreateSchema } from "@/lib/validation";

// GET /api/mrs?q=&phone=&active=true|false&limit=&offset=
export const GET = apiRoute(async (req) => {
  const sp = req.nextUrl.searchParams;
  const where: Prisma.MRWhereInput = {};

  const phone = sp.get("phone");
  if (phone) where.phone = normalizePhone(phone) ?? phone;

  const q = sp.get("q")?.trim();
  if (q) {
    where.OR = [
      { name: { contains: q } },
      { company: { contains: q } },
      { phone: { contains: q.replace(/\D/g, "") || q } },
    ];
  }

  const active = sp.get("active");
  if (active === "true" || active === "false") where.isActive = active === "true";

  const [items, total] = await Promise.all([
    prisma.mR.findMany({ where, orderBy: { createdAt: "desc" }, ...pagination(req) }),
    prisma.mR.count({ where }),
  ]);
  return NextResponse.json({ items, total });
});

// POST /api/mrs
export const POST = apiRoute(async (req) => {
  const input = mrCreateSchema.parse(await req.json());
  const mr = await createMR(input, "SYSTEM");
  return NextResponse.json(mr, { status: 201 });
});
