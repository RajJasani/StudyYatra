import type { AuthUser, UserRole } from "@studyyatra/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { AppEnv } from "../config/env.js";
import { timingSafeEqualString, verifyPreAuthCsrfToken } from "../lib/crypto.js";
import { ForbiddenError, UnauthorizedError } from "../lib/errors.js";
import type { AuthService } from "../services/authService.js";
import type { SessionData, SessionStore } from "../services/sessionStore.js";

export const SESSION_COOKIE_NAME = "sy_session";
export const CSRF_COOKIE_NAME = "sy_csrf";

declare module "fastify" {
  interface FastifyRequest {
    authUser?: AuthUser;
    authSession?: SessionData;
    authSessionId?: string;
  }
}

const PUBLIC_ROUTES = new Set([
  "GET /healthz",
  "GET /readyz",
  "GET /auth/csrf",
  "POST /auth/signup",
  "POST /auth/login",
  "POST /auth/verify-email",
  "POST /auth/resend-verification",
  "POST /auth/forgot-password",
  "POST /auth/reset-password",
  "POST /auth/oauth/google",
]);

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function normalizePath(url: string): string {
  const pathOnly = url.split("?")[0] ?? url;
  return pathOnly.length > 1 && pathOnly.endsWith("/") ? pathOnly.slice(0, -1) : pathOnly;
}

export function isPublicRoute(method: string, url: string): boolean {
  return PUBLIC_ROUTES.has(`${method.toUpperCase()} ${normalizePath(url)}`);
}

export function registerDefaultDenyAuthGuard(
  app: FastifyInstance,
  params: {
    env: AppEnv;
    sessions: SessionStore;
    authService: AuthService;
  },
): void {
  const { env, sessions, authService } = params;

  app.addHook("onRequest", async (request: FastifyRequest) => {
    const path = normalizePath(request.url);
    const method = request.method.toUpperCase();
    const routeKey = `${method} ${path}`;
    const isPublic = PUBLIC_ROUTES.has(routeKey);

    // Server-to-server Google OAuth bridge uses HMAC signature instead of browser CSRF cookie
    if (routeKey === "POST /auth/oauth/google") {
      return;
    }

    const sessionId = request.cookies[SESSION_COOKIE_NAME];
    if (sessionId) {
      const session = await sessions.getSession(sessionId);
      if (session) {
        const user = await authService.loadAuthUser(session.userId);
        if (user) {
          request.authUser = user;
          request.authSession = session;
          request.authSessionId = sessionId;
        }
      }
    }

    if (MUTATING_METHODS.has(method)) {
      const csrfHeader = request.headers["x-csrf-token"];
      const csrfCookie = request.cookies[CSRF_COOKIE_NAME];
      const headerToken = typeof csrfHeader === "string" ? csrfHeader : "";

      if (!headerToken || !csrfCookie || !timingSafeEqualString(headerToken, csrfCookie)) {
        throw new ForbiddenError("Missing or mismatched CSRF token.", "CSRF_INVALID");
      }

      if (request.authSession) {
        if (!timingSafeEqualString(headerToken, request.authSession.csrfToken)) {
          throw new ForbiddenError("Session CSRF token mismatch.", "CSRF_INVALID");
        }
      } else if (!verifyPreAuthCsrfToken(headerToken, env.AUTH_SECRET)) {
        throw new ForbiddenError("Invalid CSRF token signature.", "CSRF_INVALID");
      }
    }

    if (isPublic) {
      return;
    }

    if (!request.authUser || !request.authSession) {
      throw new UnauthorizedError("Authentication required.");
    }
  });
}

export function requireRole(...allowedRoles: readonly UserRole[]) {
  return async (request: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    if (!request.authUser) {
      throw new UnauthorizedError("Authentication required.");
    }
    if (!allowedRoles.includes(request.authUser.role)) {
      throw new ForbiddenError(
        `Role '${request.authUser.role}' is not permitted to access this resource.`,
      );
    }
  };
}

export function assertFacultySectionAccess(user: AuthUser, sectionId: string): void {
  if (user.role === "ADMIN") {
    return;
  }
  if (user.role === "FACULTY" && user.assignedSectionIds.includes(sectionId)) {
    return;
  }
  throw new ForbiddenError("You are not assigned to this section.");
}
