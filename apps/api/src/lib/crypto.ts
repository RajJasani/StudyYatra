import crypto from "node:crypto";
import argon2 from "argon2";

export async function hashPassword(plainText: string): Promise<string> {
  return argon2.hash(plainText, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifyPassword(hash: string, plainText: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plainText);
  } catch {
    return false;
  }
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function signPreAuthCsrfToken(secret: string): string {
  const nonce = generateOpaqueToken(18);
  const sig = crypto.createHmac("sha256", secret).update(nonce, "utf8").digest("base64url");
  return `${nonce}.${sig}`;
}

export function verifyPreAuthCsrfToken(token: string, secret: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return false;
  }
  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(parts[0], "utf8")
    .digest("base64url");
  return timingSafeEqualString(parts[1], expectedSig);
}

export function signInternalBridgeRequest(
  rawBody: string,
  timestampMs: string,
  secret: string,
): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`${timestampMs}.${rawBody}`, "utf8")
    .digest("hex");
}

export function verifyInternalBridgeRequest(
  rawBody: string,
  timestampMs: string,
  signatureHex: string,
  secret: string,
  maxSkewMs = 5 * 60 * 1000,
): boolean {
  const ts = Number.parseInt(timestampMs, 10);
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > maxSkewMs) {
    return false;
  }
  const expected = signInternalBridgeRequest(rawBody, timestampMs, secret);
  return timingSafeEqualString(signatureHex, expected);
}
