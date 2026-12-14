import {
  ForgotPasswordRequestSchema,
  LoginRequestSchema,
  ResendVerificationRequestSchema,
  ResetPasswordRequestSchema,
  SignupRequestSchema,
  VerifyEmailRequestSchema,
} from "@studyyatra/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { AppEnv } from "../config/env.js";
import { signPreAuthCsrfToken, verifyInternalBridgeRequest } from "../lib/crypto.js";
import { UnauthorizedError } from "../lib/errors.js";
import { CSRF_COOKIE_NAME, requireRole, SESSION_COOKIE_NAME } from "../plugins/authGuard.js";
import type { AuthService } from "../services/authService.js";
import type { CreatedSession, SessionStore } from "../services/sessionStore.js";

function isHttpsRequest(request: FastifyRequest): boolean {
  const forwarded = request.headers["x-forwarded-proto"];
  if (typeof forwarded === "string") {
    return forwarded.split(",")[0]?.trim() === "https";
  }
  return request.protocol === "https";
}

function setSessionCookies(
  reply: FastifyReply,
  session: CreatedSession,
  secureCookie: boolean,
): void {
  reply.setCookie(SESSION_COOKIE_NAME, session.sessionId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: secureCookie,
    maxAge: session.ttlSeconds,
  });

  reply.setCookie(CSRF_COOKIE_NAME, session.data.csrfToken, {
    httpOnly: false,
    sameSite: "lax",
    path: "/",
    secure: secureCookie,
    maxAge: session.ttlSeconds,
  });
}

function clearSessionCookies(reply: FastifyReply, secureCookie: boolean): void {
  reply.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: secureCookie,
  });
  reply.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    sameSite: "lax",
    path: "/",
    secure: secureCookie,
  });
}

const GoogleBridgeSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1),
  googleSub: z.string().min(1),
});

export async function registerAuthRoutes(
  app: FastifyInstance,
  params: {
    env: AppEnv;
    authService: AuthService;
    sessions: SessionStore;
  },
): Promise<void> {
  const { env, authService, sessions } = params;
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get("/auth/csrf", async (request, reply) => {
    const csrfToken = request.authSession?.csrfToken ?? signPreAuthCsrfToken(env.AUTH_SECRET);
    reply.setCookie(CSRF_COOKIE_NAME, csrfToken, {
      httpOnly: false,
      sameSite: "lax",
      path: "/",
      secure: isHttpsRequest(request),
      maxAge: 60 * 60 * 24,
    });
    return { csrfToken };
  });

  typedApp.post(
    "/auth/signup",
    { schema: { body: SignupRequestSchema } },
    async (request, reply) => {
      const result = await authService.signup({
        email: request.body.email,
        password: request.body.password,
        name: request.body.name,
        clientIp: request.ip,
      });

      return reply.status(201).send({
        message:
          "Account created. Check your email to verify your boarding pass before signing in.",
        email: result.email,
      });
    },
  );

  typedApp.post(
    "/auth/verify-email",
    { schema: { body: VerifyEmailRequestSchema } },
    async (request) => {
      await authService.verifyEmail(request.body.token);
      return { verified: true, message: "Email verified. You can now board StudyYatra." };
    },
  );

  typedApp.post(
    "/auth/resend-verification",
    { schema: { body: ResendVerificationRequestSchema } },
    async (request) => {
      await authService.resendVerification(request.body.email, request.ip);
      return {
        message:
          "If an unverified account exists for that address, a verification link has been sent.",
      };
    },
  );

  typedApp.post("/auth/login", { schema: { body: LoginRequestSchema } }, async (request, reply) => {
    const { user, session } = await authService.loginWithPassword({
      email: request.body.email,
      password: request.body.password,
      clientIp: request.ip,
      ...(request.authSessionId ? { existingSessionId: request.authSessionId } : {}),
    });

    setSessionCookies(reply, session, isHttpsRequest(request));
    return { user };
  });

  typedApp.post(
    "/auth/oauth/google",
    { schema: { body: GoogleBridgeSchema } },
    async (request, reply) => {
      const sig = request.headers["x-internal-auth-signature"];
      const ts = request.headers["x-internal-auth-timestamp"];
      if (typeof sig !== "string" || typeof ts !== "string") {
        throw new UnauthorizedError("Missing internal OAuth bridge signature.");
      }

      const rawBody = JSON.stringify(request.body);
      if (!verifyInternalBridgeRequest(rawBody, ts, sig, env.INTERNAL_AUTH_SECRET)) {
        throw new UnauthorizedError("Invalid internal OAuth bridge signature.");
      }

      const { user, session } = await authService.loginWithGoogleOAuth({
        email: request.body.email,
        name: request.body.name,
        googleSub: request.body.googleSub,
      });

      setSessionCookies(reply, session, isHttpsRequest(request));
      return { user };
    },
  );

  typedApp.post(
    "/auth/forgot-password",
    { schema: { body: ForgotPasswordRequestSchema } },
    async (request) => {
      await authService.requestPasswordReset(request.body.email, request.ip);
      return {
        message: "If an account exists for that email, a password reset link has been sent.",
      };
    },
  );

  typedApp.post(
    "/auth/reset-password",
    { schema: { body: ResetPasswordRequestSchema } },
    async (request, reply) => {
      await authService.resetPassword(request.body.token, request.body.newPassword);
      clearSessionCookies(reply, isHttpsRequest(request));
      return { reset: true, message: "Password updated. Please sign in with your new password." };
    },
  );

  typedApp.post(
    "/auth/rotate",
    { preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")] },
    async (request, reply) => {
      if (!request.authUser || !request.authSessionId) {
        throw new UnauthorizedError();
      }
      const rotated = await sessions.rotateSession(
        request.authSessionId,
        request.authUser.id,
        request.authUser.role,
      );
      setSessionCookies(reply, rotated, isHttpsRequest(request));
      return { rotated: true, csrfToken: rotated.data.csrfToken };
    },
  );

  typedApp.post(
    "/auth/logout",
    { preHandler: [requireRole("STUDENT", "FACULTY", "ADMIN")] },
    async (request, reply) => {
      if (request.authSessionId) {
        await sessions.revokeSession(request.authSessionId);
      }
      clearSessionCookies(reply, isHttpsRequest(request));
      return { loggedOut: true };
    },
  );
}
