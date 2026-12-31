import { NextResponse } from "next/server";

const PUBLIC_PATHS = [
  "/login",
  "/signup",
  "/auth/callback",
  "/api/auth",
  "/api/health",
  "/_next",
  "/favicon.ico"
];

const SNAPCHAT_DEBUG_PATHS = [
  "/api/snapchat/debug",
  "/api/snapchat/debug-breakdown",
  "/api/snapchat/debug-compare",
  "/api/snapchat/debug-stats",
  "/api/snapchat/raw-test",
  "/api/snapchat/test-fields"
];

function isPublicPath(pathname) {
  return PUBLIC_PATHS.some(
    (path) => pathname === path || pathname.startsWith(path)
  );
}

function hasAuthCookie(request) {
  return Boolean(
    request.cookies.get("sb-access-token")?.value ||
    request.cookies.get("supabase-access-token")?.value ||
    request.cookies.get("sb-refresh-token")?.value ||
    request.cookies.get("access_token")?.value
  );
}

export function middleware(request) {
  const { pathname } = request.nextUrl;
  const hostname = request.headers.get("host") || "";

  // Redirect bare domain to www for OAuth consent so httpOnly session cookies are available.
  // Vercel domain redirect strips query params; this middleware preserves them.
  if (
    pathname.startsWith("/oauth/consent") &&
    (hostname === "metricsflo.com" || hostname === "metricsflo.com:443")
  ) {
    const wwwUrl = new URL(request.url);
    wwwUrl.hostname = "www.metricsflo.com";
    return NextResponse.redirect(wwwUrl.toString(), { status: 308 });
  }

  if (
    process.env.NODE_ENV === "production" &&
    SNAPCHAT_DEBUG_PATHS.some(
      (path) => pathname === path || pathname.startsWith(`${path}/`)
    )
  ) {
    return NextResponse.json(
      { success: false, error: "Not found" },
      { status: 404 }
    );
  }

  if (isPublicPath(pathname)) return NextResponse.next();

  const isProtectedPage =
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/performance-overview") ||
    pathname.startsWith("/intelligence") ||
    pathname.startsWith("/meta") ||
    pathname.startsWith("/snapchat") ||
    pathname.startsWith("/salla") ||
    pathname.startsWith("/gtm") ||
    pathname.startsWith("/ga") ||
    pathname.startsWith("/connections") ||
    pathname.startsWith("/settings") ||
    pathname.startsWith("/agency") ||
    ["/tiktok", "/analytics", "/funnel", "/shopify", "/campaigns", "/adsets", "/ads", "/campaign-approvals", "/snap-approvals"].some(path => pathname === path || pathname.startsWith(`${path}/`));

  if (!isProtectedPage) return NextResponse.next();

  if (!hasAuthCookie(request)) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/oauth/consent",
    "/dashboard/:path*",
    "/performance-overview/:path*",
    "/intelligence/:path*",
    "/meta/:path*",
    "/snapchat/:path*",
    "/salla/:path*",
    "/ga/:path*",
    "/gtm/:path*",
    "/connections/:path*",
    "/settings/:path*",
    "/agency/:path*",
    "/tiktok/:path*", "/analytics/:path*", "/funnel/:path*", "/shopify/:path*",
    "/campaigns/:path*", "/adsets/:path*", "/ads/:path*", "/campaign-approvals/:path*", "/snap-approvals/:path*",
    "/api/snapchat/:path*"
  ]
};
