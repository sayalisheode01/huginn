import type { NextRequest } from "next/server";
import { visitorId } from "./guard";

export function visitorFrom(req: NextRequest) {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return visitorId(fwd || req.headers.get("x-real-ip") || "local");
}

/** Admin pages: open on your own machine, token-protected anywhere else. */
export function isAdmin(req: NextRequest) {
  const token = process.env.HUGINN_ADMIN_TOKEN;
  if (token) return req.headers.get("x-admin-token") === token || req.nextUrl.searchParams.get("token") === token;
  return process.env.NODE_ENV !== "production";
}

export function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

/** Same rule for server pages, which read the token from the URL or a header. */
export function adminAllowed(tokenFromUrl?: string, tokenFromHeader?: string | null) {
  const token = process.env.HUGINN_ADMIN_TOKEN;
  if (token) return tokenFromUrl === token || tokenFromHeader === token;
  return process.env.NODE_ENV !== "production";
}
