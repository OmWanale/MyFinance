/**
 * Authenticated local encryption helpers using the native Web Crypto API
 * (AES-256-GCM + PBKDF2-SHA256).
 *
 * KEY LIFECYCLE NOTE:
 * MyFinance uses HTTP-only cookie sessions with server-side Argon2id verification,
 * so the browser never retains plaintext passwords after login/reload.
 * Therefore, we do NOT silently encrypt IndexedDB rows with a hardcoded or
 * IndexedDB-stored key (which provides zero real security and risks permanent
 * data loss). These helpers provide verified cryptographic primitives for an
 * explicit user-supplied passphrase/vault unlock without storing key material
 * alongside ciphertext.
 */

export const ENCRYPTION_ENVELOPE_VERSION = 1;
export const DEFAULT_PBKDF2_ITERATIONS = 210_000;

function getSubtleCrypto() {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Web Crypto API (crypto.subtle) is unavailable in this environment.");
  }
  return subtle;
}

function bytesToBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function isEncryptedEnvelope(value) {
  return Boolean(
    value &&
      typeof value === "object" &&
      value.__mfEncrypted === true &&
      value.v === ENCRYPTION_ENVELOPE_VERSION &&
      value.alg === "AES-GCM" &&
      typeof value.iv === "string" &&
      typeof value.ct === "string"
  );
}

export async function generateAesGcmKey({ extractable = false } = {}) {
  const subtle = getSubtleCrypto();
  return subtle.generateKey({ name: "AES-GCM", length: 256 }, extractable, [
    "encrypt",
    "decrypt"
  ]);
}

export function generateSalt(length = 16) {
  const salt = new Uint8Array(length);
  globalThis.crypto.getRandomValues(salt);
  return salt;
}

/**
 * Derives a non-extractable AES-256-GCM CryptoKey from a user-supplied passphrase.
 * Never persists the passphrase or derived key in IndexedDB.
 */
export async function deriveKeyFromPassphrase(
  passphrase,
  saltBytes,
  iterations = DEFAULT_PBKDF2_ITERATIONS
) {
  if (typeof passphrase !== "string" || passphrase.length < 8) {
    throw new Error("Passphrase must be at least 8 characters.");
  }
  if (!(saltBytes instanceof Uint8Array) || saltBytes.length < 16) {
    throw new Error("Salt must be a Uint8Array of at least 16 bytes.");
  }
  const subtle = getSubtleCrypto();
  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    "raw",
    encoder.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: saltBytes,
      iterations,
      hash: "SHA-256"
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

/**
 * Encrypts a JSON-serializable financial payload with a fresh 96-bit random IV.
 */
export async function encryptLocalPayload(cryptoKey, plaintext) {
  const subtle = getSubtleCrypto();
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const encoded = new TextEncoder().encode(JSON.stringify(plaintext));
  const ciphertext = await subtle.encrypt({ name: "AES-GCM", iv }, cryptoKey, encoded);
  return {
    __mfEncrypted: true,
    v: ENCRYPTION_ENVELOPE_VERSION,
    alg: "AES-GCM",
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ciphertext))
  };
}

/**
 * Decrypts and authenticates an AES-GCM envelope.
 * Throws if the key is wrong or the IV/ciphertext has been tampered with.
 */
export async function decryptLocalPayload(cryptoKey, envelope) {
  if (!isEncryptedEnvelope(envelope)) {
    throw new Error("Invalid encrypted envelope format.");
  }
  const subtle = getSubtleCrypto();
  const iv = base64ToBytes(envelope.iv);
  const ct = base64ToBytes(envelope.ct);
  const decrypted = await subtle.decrypt({ name: "AES-GCM", iv }, cryptoKey, ct);
  return JSON.parse(new TextDecoder().decode(decrypted));
}
