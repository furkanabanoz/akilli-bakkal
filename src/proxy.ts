import { NextResponse, type NextRequest } from "next/server";

// This optimistic check only selects the public entry route. All authenticated
// routes, including the dashboard, still verify the actual session server-side.
export function proxy(request: NextRequest) {
  if (request.method !== "GET" && request.method !== "HEAD") return NextResponse.next();
  const hasSession = request.cookies.getAll().some(({ name, value }) =>
    Boolean(value) && /^(?:__Secure-)?next-auth\.session-token(?:\.\d+)?$/.test(name));
  if (hasSession) return NextResponse.next();
  const response = NextResponse.redirect(new URL("/tanitim", request.url));
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = { matcher: ["/"] };
