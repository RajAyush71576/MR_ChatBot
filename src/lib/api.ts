import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { ConflictError, NotFoundError } from "./services/mr";

type Handler<C> = (req: NextRequest, ctx: C) => Promise<Response>;

/** Wraps a route handler with API-key auth and uniform error responses. */
export function apiRoute<C>(handler: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    const expected = process.env.API_KEY;
    if (!expected || req.headers.get("x-api-key") !== expected) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    try {
      return await handler(req, ctx);
    } catch (err) {
      if (err instanceof ZodError) {
        return NextResponse.json(
          { error: "Validation failed", issues: err.issues },
          { status: 400 },
        );
      }
      if (err instanceof NotFoundError) {
        return NextResponse.json({ error: err.message }, { status: 404 });
      }
      if (err instanceof ConflictError) {
        return NextResponse.json({ error: err.message }, { status: 409 });
      }
      if (err instanceof SyntaxError) {
        return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
      }
      console.error(err);
      return NextResponse.json({ error: "Internal server error" }, { status: 500 });
    }
  };
}

export function pagination(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const take = Math.min(Math.max(Number(sp.get("limit")) || 50, 1), 200);
  const skip = Math.max(Number(sp.get("offset")) || 0, 0);
  return { take, skip };
}
