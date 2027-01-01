import argon2 from "argon2";

const ARGON2ID_OPTIONS = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 65536, // 64 MiB
  timeCost: 3,
  parallelism: 1
});

let dummyHashPromise = null;

async function getDummyHash() {
  if (!dummyHashPromise) {
    dummyHashPromise = argon2.hash("invalid-dummy-password-placeholder", ARGON2ID_OPTIONS);
  }
  return dummyHashPromise;
}

export async function hashPassword(plainPassword) {
  return argon2.hash(plainPassword, ARGON2ID_OPTIONS);
}

export async function verifyPassword(passwordHash, plainPassword) {
  if (typeof passwordHash !== "string" || !passwordHash) {
    return false;
  }
  try {
    return await argon2.verify(passwordHash, plainPassword);
  } catch {
    return false;
  }
}

/**
 * Performs a dummy Argon2id verification when a user email is not found
 * to reduce timing differences between unknown emails and wrong passwords.
 */
export async function verifyDummyPassword(plainPassword) {
  const dummyHash = await getDummyHash();
  try {
    await argon2.verify(dummyHash, plainPassword);
  } catch {
    // Always returns false
  }
  return false;
}
