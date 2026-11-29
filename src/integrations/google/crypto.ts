import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// AES-256-GCM for secrets we must keep (Google refresh tokens). The key lives only in the server
// environment (GOOGLE_TOKEN_KEY, 32 random bytes, base64), so the database only ever holds
// ciphertext. Format: "v1.<iv>.<tag>.<ciphertext>" (base64url). GCM rejects any tampering.

function keyFrom(base64: string | undefined): Buffer {
  const key = base64 ? Buffer.from(base64, "base64") : Buffer.alloc(0);
  if (key.length !== 32) throw new Error("GOOGLE_TOKEN_KEY must be 32 bytes, base64-encoded.");
  return key;
}

export function encryptSecret(plain: string, keyBase64 = process.env.GOOGLE_TOKEN_KEY): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(keyBase64), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

export function decryptSecret(payload: string, keyBase64 = process.env.GOOGLE_TOKEN_KEY): string {
  const [version, iv, tag, data] = payload.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Unreadable secret.");
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(keyBase64), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}
