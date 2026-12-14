import { generateKeyPairSync, createSign } from "node:crypto";
import http from "node:http";
import { buildApp } from "../app.js";
import {
  CapturingMailer,
  createTestPrisma,
  InMemoryRateLimitStore,
  InMemorySessionStore,
  TEST_ENV,
} from "./inMemoryAuthHarness.js";

function base64Url(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function startOidcMockServer(port: number, issuer: string, clientId: string): Promise<http.Server> {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = publicKey.export({ format: "jwk" }) as Record<string, unknown>;
  const kid = "e2e-rsa-1";
  const noncesByCode = new Map<string, string | undefined>();
  let codeCounter = 0;

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? "/", issuer);

    if (reqUrl.pathname === "/.well-known/openid-configuration") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          userinfo_endpoint: `${issuer}/userinfo`,
          jwks_uri: `${issuer}/jwks`,
          response_types_supported: ["code"],
          subject_types_supported: ["public"],
          id_token_signing_alg_values_supported: ["RS256"],
        }),
      );
      return;
    }

    if (reqUrl.pathname === "/jwks") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          keys: [{ ...jwk, kid, use: "sig", alg: "RS256" }],
        }),
      );
      return;
    }

    if (reqUrl.pathname === "/authorize") {
      const redirectUri = reqUrl.searchParams.get("redirect_uri") ?? "";
      const state = reqUrl.searchParams.get("state") ?? "";
      const nonce = reqUrl.searchParams.get("nonce") ?? undefined;
      codeCounter += 1;
      const code = `mock-code-${codeCounter}`;
      noncesByCode.set(code, nonce);

      const callback = new URL(redirectUri);
      callback.searchParams.set("code", code);
      if (state) callback.searchParams.set("state", state);

      res.writeHead(302, { Location: callback.toString() });
      res.end();
      return;
    }

    if (reqUrl.pathname === "/token" && req.method === "POST") {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const bodyParams = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
        const code = bodyParams.get("code") ?? "";
        const nonce = noncesByCode.get(code);
        const nowSec = Math.floor(Date.now() / 1000);

        const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT", kid }));
        const payloadObj: Record<string, unknown> = {
          iss: issuer,
          aud: clientId,
          sub: "google-e2e-sub-101",
          email: "meera.patel@msot.studyyatra.in",
          email_verified: true,
          name: "Meera Patel",
          iat: nowSec,
          exp: nowSec + 3600,
        };
        if (nonce) {
          payloadObj.nonce = nonce;
        }
        const payload = base64Url(JSON.stringify(payloadObj));
        const signer = createSign("RSA-SHA256");
        signer.update(`${header}.${payload}`);
        const signature = base64Url(signer.sign(privateKey));
        const idToken = `${header}.${payload}.${signature}`;

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            access_token: "mock-google-access-token",
            token_type: "Bearer",
            expires_in: 3600,
            id_token: idToken,
            scope: "openid email profile",
          }),
        );
      });
      return;
    }

    if (reqUrl.pathname === "/userinfo") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          sub: "google-e2e-sub-101",
          email: "meera.patel@msot.studyyatra.in",
          email_verified: true,
          name: "Meera Patel",
        }),
      );
      return;
    }

    res.writeHead(404);
    res.end();
  });

  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

async function main(): Promise<void> {
  const apiPort = Number(process.env.E2E_API_PORT ?? 4100);
  const controlPort = Number(process.env.E2E_CONTROL_PORT ?? 4101);
  const oidcPort = Number(process.env.E2E_OIDC_PORT ?? 4200);
  const webUrl = process.env.E2E_WEB_URL ?? "http://localhost:3100";

  const { prisma } = createTestPrisma();
  const sessions = new InMemorySessionStore();
  const rateLimiter = new InMemoryRateLimitStore();
  const mailer = new CapturingMailer();

  const app = await buildApp({
    env: {
      ...TEST_ENV,
      API_PORT: apiPort,
      APP_BASE_URL: webUrl,
      CORS_ORIGIN: webUrl,
      LOGIN_RATE_LIMIT_MAX: 100,
    },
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

  await app.listen({ port: apiPort, host: "127.0.0.1" });

  const controlServer = http.createServer((req, res) => {
    if (req.url === "/last-verification-token") {
      const latest = mailer.verificationTokens[mailer.verificationTokens.length - 1] ?? null;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(latest));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => {
    controlServer.listen(controlPort, "127.0.0.1", () => resolve());
  });

  const oidcServer = await startOidcMockServer(
    oidcPort,
    `http://127.0.0.1:${oidcPort}`,
    "e2e-google-client-id",
  );

  const shutdown = async () => {
    oidcServer.close();
    controlServer.close();
    await app.close();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

void main();
