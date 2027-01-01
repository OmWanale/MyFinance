import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function generateOpaqueToken(byteLength = 32) {
  return randomBytes(byteLength).toString("base64url");
}

export function hashToken(token) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function timingSafeEqualHex(hexA, hexB) {
  if (typeof hexA !== "string" || typeof hexB !== "string") {
    return false;
  }
  if (hexA.length !== hexB.length || hexA.length === 0) {
    return false;
  }

  try {
    const bufferA = Buffer.from(hexA, "hex");
    const bufferB = Buffer.from(hexB, "hex");
    if (bufferA.length !== bufferB.length || bufferA.length === 0) {
      return false;
    }
    return timingSafeEqual(bufferA, bufferB);
  } catch {
    return false;
  }
}
