import { NextResponse, type NextRequest } from "next/server";

// Optimistic check only: pages need a session cookie, otherwise go to /login.
// The landing page (/) is public; signed-in visitors skip it and go to /dashboard.
// The real check (is the session valid?) happens in every API route via
// requireUser(), so a stale cookie gets 401s and the app signs out.
const SESSION_COOKIE = "folio_session";

export function proxy(request: NextRequest) {
  const signedIn = request.cookies.has(SESSION_COOKIE);
  if (request.nextUrl.pathname === "/") {
    return signedIn ? NextResponse.redirect(new URL("/dashboard", request.url)) : NextResponse.next();
  }
  if (signedIn) return NextResponse.next();
  const url = new URL("/login", request.url);
  const next = request.nextUrl.pathname + request.nextUrl.search;
  if (next !== "/dashboard") url.searchParams.set("next", next);
  return NextResponse.redirect(url);
}

export const config = {
  // Every page except /login (/ is handled above). API routes, Next internals and static files are excluded:
  // APIs answer 401 themselves, and devices must reach /api/scan without signing in.
  matcher: ["/((?!login|api/|_next/|favicon\\.ico|.*\\.[a-zA-Z0-9]+$).*)"],
};
