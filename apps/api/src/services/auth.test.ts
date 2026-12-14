import type { FastifyInstance } from "fastify";
import { describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { hashPassword, signInternalBridgeRequest } from "../lib/crypto.js";
import {
  CapturingMailer,
  createTestPrisma,
  InMemoryRateLimitStore,
  InMemorySessionStore,
  TEST_ENV,
} from "../test/inMemoryAuthHarness.js";

function extractCookie(setCookies: string | string[] | undefined, name: string): string {
  const list = Array.isArray(setCookies) ? setCookies : setCookies ? [setCookies] : [];
  for (const raw of list) {
    const firstPart = raw.split(";")[0] ?? "";
    const eqIdx = firstPart.indexOf("=");
    if (eqIdx > 0 && firstPart.slice(0, eqIdx) === name) {
      return firstPart.slice(eqIdx + 1);
    }
  }
  return "";
}

async function getPreAuthCsrf(app: FastifyInstance): Promise<{ cookie: string; token: string }> {
  const res = await app.inject({ method: "GET", url: "/auth/csrf" });
  expect(res.statusCode).toBe(200);
  const body = res.json() as { csrfToken: string };
  const cookieVal = extractCookie(res.headers["set-cookie"], "sy_csrf");
  return { cookie: `sy_csrf=${cookieVal}`, token: body.csrfToken };
}

describe("Auth, RBAC, Rate Limit, Lockout, CSRF, and Onboarding", () => {
  it("enforces email domain restrictions + admin allowlist, argon2id signup, email verification, and password reset session revocation", async () => {
    const { prisma, users } = createTestPrisma();
    const sessions = new InMemorySessionStore();
    const rateLimiter = new InMemoryRateLimitStore();
    const mailer = new CapturingMailer();

    const adminHash = await hashPassword("AdminPass123!");
    users.push({
      id: "usr-admin",
      email: "admin@msot.studyyatra.in",
      name: "Admin User",
      role: "ADMIN",
      passwordHash: adminHash,
      emailVerifiedAt: new Date(),
      googleSub: null,
      onboardingCompleted: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      campusId: "camp-blr",
      sectionId: null,
      isAnonymous: false,
      displayAlias: "Controller",
      lastActiveAt: new Date(),
    });

    const app = await buildApp({
      env: TEST_ENV,
      prisma,
      sessions,
      rateLimiter,
      mailer,
      enableLogger: false,
      probes: {
        checkPostgres: async () => ({ status: "up", latencyMs: 1 }),
        checkRedis: async () => ({ status: "up", latencyMs: 1 }),
      },
    });

    const csrf = await getPreAuthCsrf(app);

    // 1. Disallowed domain blocked
    const disallowed = await app.inject({
      method: "POST",
      url: "/auth/signup",
      headers: { cookie: csrf.cookie, "x-csrf-token": csrf.token },
      payload: {
        email: "outsider@gmail.com",
        password: "StrongPassword1!",
        name: "Outsider",
      },
    });
    expect(disallowed.statusCode).toBe(403);
    expect((disallowed.json() as { error: { code: string } }).error.code).toBe(
      "DOMAIN_NOT_ALLOWED",
    );

    // 2. Admin adds outsider@gmail.com to EmailAllowlist
    const adminLogin = await app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { cookie: csrf.cookie, "x-csrf-token": csrf.token },
      payload: { email: "admin@msot.studyyatra.in", password: "AdminPass123!" },
    });
    expect(adminLogin.statusCode).toBe(200);
    const adminSess = extractCookie(adminLogin.headers["set-cookie"], "sy_session");
    const adminCsrf = extractCookie(adminLogin.headers["set-cookie"], "sy_csrf");

    const addAllowlist = await app.inject({
      method: "POST",
      url: "/admin/allowlist",
      headers: {
        cookie: `sy_session=${adminSess}; sy_csrf=${adminCsrf}`,
        "x-csrf-token": adminCsrf,
      },
      payload: { email: "outsider@gmail.com", note: "Guest workshop participant" },
    });
    expect(addAllowlist.statusCode).toBe(201);

    // 3. Now allowlisted email can sign up
    const signupRes = await app.inject({
      method: "POST",
      url: "/auth/signup",
      headers: { cookie: csrf.cookie, "x-csrf-token": csrf.token },
      payload: {
        email: "outsider@gmail.com",
        password: "StrongPassword1!",
        name: "Riya Sharma",
      },
    });
    expect(signupRes.statusCode).toBe(201);
    const createdStudent = users.find((u) => u.email === "outsider@gmail.com");
    expect(createdStudent?.passwordHash).toContain("$argon2id$");
    expect(mailer.verificationTokens).toHaveLength(1);

    // 4. Unverified login rejected
    const unverifiedLogin = await app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { cookie: csrf.cookie, "x-csrf-token": csrf.token },
      payload: { email: "outsider@gmail.com", password: "StrongPassword1!" },
    });
    expect(unverifiedLogin.statusCode).toBe(403);
    expect((unverifiedLogin.json() as { error: { code: string } }).error.code).toBe(
      "EMAIL_NOT_VERIFIED",
    );

    // 5. Verify email with single-use token
    const verifyToken = mailer.verificationTokens[0]?.token ?? "";
    const verifyRes = await app.inject({
      method: "POST",
      url: "/auth/verify-email",
      headers: { cookie: csrf.cookie, "x-csrf-token": csrf.token },
      payload: { token: verifyToken },
    });
    expect(verifyRes.statusCode).toBe(200);

    // Reusing token fails
    const reuseVerify = await app.inject({
      method: "POST",
      url: "/auth/verify-email",
      headers: { cookie: csrf.cookie, "x-csrf-token": csrf.token },
      payload: { token: verifyToken },
    });
    expect(reuseVerify.statusCode).toBe(400);

    // 6. Verified login succeeds & sets httpOnly cookie + rotates session on onboarding
    const loginRes = await app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { cookie: csrf.cookie, "x-csrf-token": csrf.token },
      payload: { email: "outsider@gmail.com", password: "StrongPassword1!" },
    });
    expect(loginRes.statusCode).toBe(200);
    const stuSess1 = extractCookie(loginRes.headers["set-cookie"], "sy_session");
    const stuCsrf1 = extractCookie(loginRes.headers["set-cookie"], "sy_csrf");
    expect(stuSess1.length).toBeGreaterThan(20);

    // 7. Complete onboarding -> rotates session
    const onboardRes = await app.inject({
      method: "POST",
      url: "/onboarding",
      headers: {
        cookie: `sy_session=${stuSess1}; sy_csrf=${stuCsrf1}`,
        "x-csrf-token": stuCsrf1,
      },
      payload: {
        campusId: "camp-blr",
        sectionId: "sec-blr-a",
        displayAlias: "Konkan Sprinter",
        isAnonymous: true,
        tourCompleted: true,
      },
    });
    expect(onboardRes.statusCode).toBe(200);
    const stuSess2 = extractCookie(onboardRes.headers["set-cookie"], "sy_session");
    expect(stuSess2).not.toBe(stuSess1);

    // Old session revoked after rotation
    const oldMe = await app.inject({
      method: "GET",
      url: "/me",
      headers: { cookie: `sy_session=${stuSess1}` },
    });
    expect(oldMe.statusCode).toBe(401);

    // 8. Password reset revokes all active sessions
    const forgotRes = await app.inject({
      method: "POST",
      url: "/auth/forgot-password",
      headers: { cookie: csrf.cookie, "x-csrf-token": csrf.token },
      payload: { email: "outsider@gmail.com" },
    });
    expect(forgotRes.statusCode).toBe(200);
    const resetToken = mailer.resetTokens[0]?.token ?? "";

    const resetRes = await app.inject({
      method: "POST",
      url: "/auth/reset-password",
      headers: { cookie: csrf.cookie, "x-csrf-token": csrf.token },
      payload: { token: resetToken, newPassword: "NewStrongPassword9!" },
    });
    expect(resetRes.statusCode).toBe(200);

    const revokedAfterReset = await app.inject({
      method: "GET",
      url: "/me",
      headers: { cookie: `sy_session=${stuSess2}` },
    });
    expect(revokedAfterReset.statusCode).toBe(401);

    await app.close();
  });

  it("enforces RBAC role boundaries (default deny, student vs faculty vs admin, faculty section scoping) and CSRF", async () => {
    const { prisma, users, facultySections } = createTestPrisma();
    const sessions = new InMemorySessionStore();
    const rateLimiter = new InMemoryRateLimitStore();

    users.push(
      {
        id: "stu-1",
        email: "stu1@msot.studyyatra.in",
        name: "Student One",
        role: "STUDENT",
        passwordHash: null,
        emailVerifiedAt: new Date(),
        googleSub: null,
        onboardingCompleted: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        campusId: "camp-blr",
        sectionId: "sec-blr-a",
        isAnonymous: false,
        displayAlias: "Student One",
        lastActiveAt: new Date(),
      },
      {
        id: "fac-1",
        email: "fac1@msot.studyyatra.in",
        name: "Faculty One",
        role: "FACULTY",
        passwordHash: null,
        emailVerifiedAt: new Date(),
        googleSub: null,
        onboardingCompleted: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        campusId: "camp-blr",
        sectionId: null,
        isAnonymous: false,
        displayAlias: "Faculty One",
        lastActiveAt: new Date(),
      },
      {
        id: "adm-1",
        email: "adm1@msot.studyyatra.in",
        name: "Admin One",
        role: "ADMIN",
        passwordHash: null,
        emailVerifiedAt: new Date(),
        googleSub: null,
        onboardingCompleted: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        campusId: "camp-blr",
        sectionId: null,
        isAnonymous: false,
        displayAlias: "Admin One",
        lastActiveAt: new Date(),
      },
    );
    facultySections.push({ facultyId: "fac-1", sectionId: "sec-blr-a" });

    const stuSess = await sessions.createSession("stu-1", "STUDENT");
    const facSess = await sessions.createSession("fac-1", "FACULTY");
    const admSess = await sessions.createSession("adm-1", "ADMIN");

    const app = await buildApp({
      env: TEST_ENV,
      prisma,
      sessions,
      rateLimiter,
      enableLogger: false,
      probes: {
        checkPostgres: async () => ({ status: "up", latencyMs: 1 }),
        checkRedis: async () => ({ status: "up", latencyMs: 1 }),
      },
    });

    // Unauthenticated denied by default
    expect((await app.inject({ method: "GET", url: "/me" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/campuses" })).statusCode).toBe(401);
    expect(
      (await app.inject({ method: "GET", url: "/sections/sec-blr-a/roster" })).statusCode,
    ).toBe(401);

    // Student cannot hit faculty or admin routes
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/sections/sec-blr-a/roster",
          headers: { cookie: `sy_session=${stuSess.sessionId}` },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/admin/allowlist",
          headers: { cookie: `sy_session=${stuSess.sessionId}` },
        })
      ).statusCode,
    ).toBe(403);

    // Faculty CAN view assigned section, CANNOT view other sections, CANNOT hit admin routes
    const ownSection = await app.inject({
      method: "GET",
      url: "/sections/sec-blr-a/roster",
      headers: { cookie: `sy_session=${facSess.sessionId}` },
    });
    expect(ownSection.statusCode).toBe(200);

    const otherSection = await app.inject({
      method: "GET",
      url: "/sections/sec-pun-a/roster",
      headers: { cookie: `sy_session=${facSess.sessionId}` },
    });
    expect(otherSection.statusCode).toBe(403);

    const facAdmin = await app.inject({
      method: "GET",
      url: "/admin/allowlist",
      headers: { cookie: `sy_session=${facSess.sessionId}` },
    });
    expect(facAdmin.statusCode).toBe(403);

    // Admin can view any section and allowlist
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/sections/sec-pun-a/roster",
          headers: { cookie: `sy_session=${admSess.sessionId}` },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/admin/allowlist",
          headers: { cookie: `sy_session=${admSess.sessionId}` },
        })
      ).statusCode,
    ).toBe(200);

    // CSRF rejection on mutating endpoint without valid x-csrf-token
    const missingCsrf = await app.inject({
      method: "POST",
      url: "/admin/allowlist",
      headers: { cookie: `sy_session=${admSess.sessionId}` },
      payload: { email: "guest@example.com" },
    });
    expect(missingCsrf.statusCode).toBe(403);
    expect((missingCsrf.json() as { error: { code: string } }).error.code).toBe("CSRF_INVALID");

    // Google OAuth bridge rejects unsigned calls and succeeds with valid HMAC
    const unsignedBridge = await app.inject({
      method: "POST",
      url: "/auth/oauth/google",
      payload: {
        email: "aarav@msot.studyyatra.in",
        name: "Aarav Patel",
        googleSub: "google-sub-123",
      },
    });
    expect(unsignedBridge.statusCode).toBe(401);

    const bridgeBody = {
      email: "aarav@msot.studyyatra.in",
      name: "Aarav Patel",
      googleSub: "google-sub-123",
    };
    const ts = String(Date.now());
    const sig = signInternalBridgeRequest(
      JSON.stringify(bridgeBody),
      ts,
      TEST_ENV.INTERNAL_AUTH_SECRET,
    );
    const signedBridge = await app.inject({
      method: "POST",
      url: "/auth/oauth/google",
      headers: {
        "x-internal-auth-timestamp": ts,
        "x-internal-auth-signature": sig,
      },
      payload: bridgeBody,
    });
    expect(signedBridge.statusCode).toBe(200);
    expect(extractCookie(signedBridge.headers["set-cookie"], "sy_session").length).toBeGreaterThan(
      20,
    );

    await app.close();
  });

  it("enforces login rate limiting (429) and exponential account lockout (423)", async () => {
    const { prisma, users } = createTestPrisma();
    const sessions = new InMemorySessionStore();
    const rateLimiter = new InMemoryRateLimitStore();

    users.push({
      id: "stu-lock",
      email: "lockme@msot.studyyatra.in",
      name: "Locked Student",
      role: "STUDENT",
      passwordHash: await hashPassword("CorrectPass123!"),
      emailVerifiedAt: new Date(),
      googleSub: null,
      onboardingCompleted: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      campusId: "camp-blr",
      sectionId: "sec-blr-a",
      isAnonymous: false,
      displayAlias: "Locked",
      lastActiveAt: new Date(),
    });

    const app = await buildApp({
      env: {
        ...TEST_ENV,
        LOGIN_RATE_LIMIT_MAX: 6,
        LOCKOUT_THRESHOLD: 3,
        LOCKOUT_BASE_SEC: 30,
      },
      prisma,
      sessions,
      rateLimiter,
      enableLogger: false,
      probes: {
        checkPostgres: async () => ({ status: "up", latencyMs: 1 }),
        checkRedis: async () => ({ status: "up", latencyMs: 1 }),
      },
    });

    const csrf = await getPreAuthCsrf(app);

    // 2 failed attempts -> 400
    for (let i = 0; i < 2; i++) {
      const res = await app.inject({
        method: "POST",
        url: "/auth/login",
        headers: { cookie: csrf.cookie, "x-csrf-token": csrf.token },
        payload: { email: "lockme@msot.studyyatra.in", password: "WrongPassword!" },
      });
      expect(res.statusCode).toBe(400);
    }

    // 3rd failed attempt triggers account lockout (423 + Retry-After)
    const lockedRes = await app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { cookie: csrf.cookie, "x-csrf-token": csrf.token },
      payload: { email: "lockme@msot.studyyatra.in", password: "WrongPassword!" },
    });
    expect(lockedRes.statusCode).toBe(423);
    expect(Number(lockedRes.headers["retry-after"])).toBeGreaterThanOrEqual(29);

    // Even valid password rejected while locked
    const stillLocked = await app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { cookie: csrf.cookie, "x-csrf-token": csrf.token },
      payload: { email: "lockme@msot.studyyatra.in", password: "CorrectPass123!" },
    });
    expect(stillLocked.statusCode).toBe(423);

    // Rate limit hits 429 after LOGIN_RATE_LIMIT_MAX (6) attempts
    for (let i = 0; i < 2; i++) {
      await app.inject({
        method: "POST",
        url: "/auth/login",
        headers: { cookie: csrf.cookie, "x-csrf-token": csrf.token },
        payload: { email: "lockme@msot.studyyatra.in", password: "WrongPassword!" },
      });
    }
    const rateLimited = await app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { cookie: csrf.cookie, "x-csrf-token": csrf.token },
      payload: { email: "lockme@msot.studyyatra.in", password: "WrongPassword!" },
    });
    expect(rateLimited.statusCode).toBe(429);
    expect(Number(rateLimited.headers["retry-after"])).toBeGreaterThan(0);

    await app.close();
  });
});
