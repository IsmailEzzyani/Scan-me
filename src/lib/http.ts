import { NextResponse } from "next/server";
import type { ZodError } from "zod";

export function json(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status });
}
export function badRequest(message: string, details?: unknown): NextResponse {
  return NextResponse.json({ error: message, details }, { status: 400 });
}
export function unauthorized(message = "unauthorized"): NextResponse {
  return NextResponse.json({ error: message }, { status: 401 });
}
export function forbidden(message = "forbidden"): NextResponse {
  return NextResponse.json({ error: message }, { status: 403 });
}
export function notFound(message = "not_found"): NextResponse {
  return NextResponse.json({ error: message }, { status: 404 });
}
export function tooMany(message = "rate_limited"): NextResponse {
  return NextResponse.json({ error: message }, { status: 429 });
}
export function serverError(message = "server_error"): NextResponse {
  return NextResponse.json({ error: message }, { status: 500 });
}
export function zodError(e: ZodError): NextResponse {
  return NextResponse.json({ error: "validation_error", details: e.flatten() }, { status: 422 });
}
