import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { apiRoute, pagination } from "@/lib/api";
import { prisma } from "@/lib/db";
import { recordEvent } from "@/lib/services/events";
import { NotFoundError } from "@/lib/services/mr";
import { eventSchema } from "@/lib/validation";

// GET /api/events?mrId=&conversationId=&requestRef=&eventType=&actor=&from=&to=
export const GET = apiRoute(async (req) => {
  const sp = req.nextUrl.searchParams;
  const where: Prisma.ActivityEventWhereInput = {};
  for (const key of ["mrId", "conversationId", "requestRef", "eventType", "actor"] as const) {
    const v = sp.get(key);
    if (v) where[key] = v;
  }
  const from = sp.get("from");
  const to = sp.get("to");
  if (from || to) {
    where.createdAt = {
      ...(from ? { gte: new Date(from) } : {}),
      ...(to ? { lte: new Date(to) } : {}),
    };
  }

  const [items, total] = await Promise.all([
    prisma.activityEvent.findMany({
      where,
      include: { mr: { select: { id: true, name: true, phone: true } } },
      orderBy: { createdAt: "desc" },
      ...pagination(req),
    }),
    prisma.activityEvent.count({ where }),
  ]);
  return NextResponse.json({ items, total });
});

// POST /api/events  (custom events from the bot: approvals, reminders, etc.)
export const POST = apiRoute(async (req) => {
  const { phone, ...input } = eventSchema.parse(await req.json());
  let mrId = input.mrId ?? null;
  if (!mrId && phone) {
    const mr = await prisma.mR.findUnique({ where: { phone } });
    if (!mr) throw new NotFoundError(`No MR with phone ${phone}`);
    mrId = mr.id;
  }
  const event = await recordEvent({ ...input, mrId });
  return NextResponse.json(event, { status: 201 });
});
