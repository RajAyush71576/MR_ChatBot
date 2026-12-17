import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api";
import { prisma } from "@/lib/db";
import { NotFoundError } from "@/lib/services/mr";

type Ctx = { params: Promise<{ id: string }> };

// GET /api/conversations/:id  (full transcript + events)
export const GET = apiRoute<Ctx>(async (_req, { params }) => {
  const { id } = await params;
  const conversation = await prisma.conversation.findUnique({
    where: { id },
    include: {
      mr: true,
      messages: { orderBy: { createdAt: "asc" } },
      events: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!conversation) throw new NotFoundError("Conversation not found");
  return NextResponse.json(conversation);
});
