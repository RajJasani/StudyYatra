import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const session = (await auth()) as {
    user?: { email?: string | null; name?: string | null };
    googleSub?: string;
  } | null;

  const email = session?.user?.email;
  const name = session?.user?.name || email || "StudyYatra Traveller";
  const googleSub = session?.googleSub;

  const hostHeader = request.headers.get("x-forwarded-host") || request.headers.get("host");
  const protoHeader =
    request.headers.get("x-forwarded-proto") || request.nextUrl.protocol.replace(":", "") || "http";
  const publicOrigin = hostHeader ? `${protoHeader}://${hostHeader}` : request.nextUrl.origin;

  if (!email || !googleSub) {
    return NextResponse.redirect(new URL("/login?error=oauth_failed", publicOrigin));
  }

  const apiInternal = process.env.API_INTERNAL_URL || "http://127.0.0.1:4000";
  const secret =
    process.env.INTERNAL_AUTH_SECRET || "dev_only_replace_with_32_plus_char_internal_secret";
  const payload = JSON.stringify({ email, name, googleSub });
  const timestamp = String(Date.now());
  const signature = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${payload}`, "utf8")
    .digest("hex");

  const apiResponse = await fetch(`${apiInternal}/auth/oauth/google`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-internal-auth-timestamp": timestamp,
      "x-internal-auth-signature": signature,
    },
    body: payload,
  });

  if (!apiResponse.ok) {
    const errBody = (await apiResponse.json().catch(() => null)) as {
      error?: { code?: string };
    } | null;
    const code =
      errBody?.error?.code === "DOMAIN_NOT_ALLOWED" ? "domain_not_allowed" : "oauth_failed";
    return NextResponse.redirect(new URL(`/login?error=${code}`, publicOrigin));
  }

  const data = (await apiResponse.json()) as {
    user: { onboardingCompleted: boolean };
  };

  const target = data.user.onboardingCompleted ? "/" : "/onboarding";
  const redirectResponse = NextResponse.redirect(new URL(target, publicOrigin));

  const setCookies =
    typeof apiResponse.headers.getSetCookie === "function"
      ? apiResponse.headers.getSetCookie()
      : [];
  for (const cookieStr of setCookies) {
    redirectResponse.headers.append("Set-Cookie", cookieStr);
  }

  return redirectResponse;
}
