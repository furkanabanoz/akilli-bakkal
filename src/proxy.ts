import { NextResponse, type NextRequest } from "next/server";
import { WORKSPACE_ACCESS_COOKIE } from "@/lib/workspace-access-cookie";

export function proxy(request: NextRequest) {
  const response = NextResponse.next();
  if (!request.cookies.has(WORKSPACE_ACCESS_COOKIE)) return response;

  response.cookies.set(WORKSPACE_ACCESS_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  return response;
}

export const config = {
  matcher: ["/sales", "/api/auth/signout"],
};
