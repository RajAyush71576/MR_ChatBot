import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { apiRoute, pagination } from "@/lib/api";
import { prisma } from "@/lib/db";
import { normalizePhone } from "@/lib/phone";

// GET /api/conversations?mrId=&phone=&status=OPEN|CLOSED&from=&to=&limit=&offset=
export const GET = apiRoute(async (req) => {
  const sp = req.nextUrl.searchParams;
  const where: Prisma.ConversationWhereInput = {};

  const mrId = sp.get("mrId");
  if (mrId) where.mrId = mrId;

  const phone = sp.get("phone");
  if (phone) where.mr = { phone: normalizePhone(phone) ?? phone };

  const status = sp.get("status");
  if (status === "OPEN" || status === "CLOSED") where.status = status;

  const from = sp.get("from");
  const to = sp.get("to");
  if (from || to) {
    where.startedAt = {
      ...(from ? { gte: new Date(from) } : {}),
      ...(to ? { lte: new Date(to) } : {}),
    };
  }

  const [items, total] = await Promise.all([
    prisma.conversation.findMany({
      where,
      include: { mr: { select: { id: true, name: true, phone: true, company: true } } },
      orderBy: { startedAt: "desc" },
      ...pagination(req),
    }),
    prisma.conversation.count({ where }),
  ]);
  return NextResponse.json({ items, total });
});
