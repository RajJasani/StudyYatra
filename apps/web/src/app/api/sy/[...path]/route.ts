import { NextRequest, NextResponse } from "next/server";

async function proxyToApi(
  request: NextRequest,
  context: { params: { path: string[] } },
): Promise<NextResponse> {
  const apiInternal = process.env.API_INTERNAL_URL || "http://127.0.0.1:4000";
  const targetPath = context.params.path.join("/");
  const search = request.nextUrl.search;
  const targetUrl = `${apiInternal}/${targetPath}${search}`;

  const headers = new Headers();
  const forwardHeaders = ["cookie", "content-type", "x-csrf-token", "authorization", "accept"];
  for (const name of forwardHeaders) {
    const val = request.headers.get(name);
    if (val !== null) {
      headers.set(name, val);
    }
  }

  const method = request.method.toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD";
  const bodyBuffer = hasBody ? await request.arrayBuffer() : undefined;

  const upstream = await fetch(targetUrl, {
    method,
    headers,
    ...(bodyBuffer !== undefined && bodyBuffer.byteLength > 0 ? { body: bodyBuffer } : {}),
    redirect: "manual",
  });

  const responseHeaders = new Headers();
  const contentType = upstream.headers.get("content-type");
  if (contentType) {
    responseHeaders.set("content-type", contentType);
  }
  const retryAfter = upstream.headers.get("retry-after");
  if (retryAfter) {
    responseHeaders.set("retry-after", retryAfter);
  }

  const setCookies =
    typeof upstream.headers.getSetCookie === "function" ? upstream.headers.getSetCookie() : [];
  for (const cookieStr of setCookies) {
    responseHeaders.append("set-cookie", cookieStr);
  }

  const responseBuffer = await upstream.arrayBuffer();
  return new NextResponse(responseBuffer, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export async function GET(
  request: NextRequest,
  context: { params: { path: string[] } },
): Promise<NextResponse> {
  return proxyToApi(request, context);
}

export async function POST(
  request: NextRequest,
  context: { params: { path: string[] } },
): Promise<NextResponse> {
  return proxyToApi(request, context);
}

export async function PUT(
  request: NextRequest,
  context: { params: { path: string[] } },
): Promise<NextResponse> {
  return proxyToApi(request, context);
}

export async function PATCH(
  request: NextRequest,
  context: { params: { path: string[] } },
): Promise<NextResponse> {
  return proxyToApi(request, context);
}

export async function DELETE(
  request: NextRequest,
  context: { params: { path: string[] } },
): Promise<NextResponse> {
  return proxyToApi(request, context);
}
