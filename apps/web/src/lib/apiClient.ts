export interface ApiClientError extends Error {
  code: string;
  status: number;
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function readCookie(name: string): string | null {
  if (typeof document === "undefined") {
    return null;
  }
  const cookies = document.cookie.split(";");
  for (const raw of cookies) {
    const trimmed = raw.trim();
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx > 0 && trimmed.slice(0, eqIdx) === name) {
      return decodeURIComponent(trimmed.slice(eqIdx + 1));
    }
  }
  return null;
}

async function ensureCsrfToken(): Promise<string> {
  const existing = readCookie("sy_csrf");
  if (existing) {
    return existing;
  }
  const res = await fetch("/api/sy/auth/csrf", {
    method: "GET",
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error("Unable to initialize CSRF protection");
  }
  const data = (await res.json()) as { csrfToken: string };
  return data.csrfToken;
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);

  if (!headers.has("Content-Type") && init.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  if (MUTATING_METHODS.has(method)) {
    const csrfToken = await ensureCsrfToken();
    headers.set("x-csrf-token", csrfToken);
  }

  const response = await fetch(`/api/sy${path}`, {
    ...init,
    method,
    headers,
    credentials: "include",
  });

  const body = (await response.json().catch(() => null)) as
    { error?: { code?: string; message?: string } } | T | null;

  if (!response.ok) {
    const errPayload = body as { error?: { code?: string; message?: string } } | null;
    const err = new Error(
      errPayload?.error?.message ?? `Request failed (${response.status})`,
    ) as ApiClientError;
    err.code = errPayload?.error?.code ?? "INTERNAL_SERVER_ERROR";
    err.status = response.status;
    throw err;
  }

  return body as T;
}
