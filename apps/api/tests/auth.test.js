import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { API_ROUTES, CSRF_HEADER_NAME, SESSION_COOKIE_NAME } from "@my-finance/shared";
import { createApp } from "../src/app.js";
import { hashToken } from "../src/lib/crypto.js";

function createInMemoryAuthRepository() {
  const usersById = new Map();
  const usersByEmail = new Map();
  const sessionsById = new Map();
  const sessionsByTokenHash = new Map();

  function selectPublicUser(user) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt
    };
  }

  return {
    _state: { usersById, usersByEmail, sessionsById, sessionsByTokenHash },

    async findUserByEmailForAuth(email) {
      const user = usersByEmail.get(email);
      return user ? { ...user } : null;
    },

    async createUserWithSession({
      name,
      email,
      passwordHash,
      tokenHash,
      csrfTokenHash,
      expiresAt,
      userAgent,
      ipAddress
    }) {
      if (usersByEmail.has(email)) {
        const error = new Error("Unique constraint failed on email");
        error.code = "P2002";
        throw error;
      }

      const now = new Date();
      const user = {
        id: `usr_${randomUUID()}`,
        name,
        email,
        passwordHash,
        createdAt: now,
        updatedAt: now
      };

      const session = {
        id: `ses_${randomUUID()}`,
        tokenHash,
        csrfTokenHash,
        userId: user.id,
        expiresAt,
        lastActiveAt: now,
        userAgent: userAgent ?? null,
        ipAddress: ipAddress ?? null,
        createdAt: now
      };

      usersById.set(user.id, user);
      usersByEmail.set(email, user);
      sessionsById.set(session.id, session);
      sessionsByTokenHash.set(tokenHash, session);

      return {
        user: selectPublicUser(user),
        session: { id: session.id, expiresAt: session.expiresAt }
      };
    },

    async createSession({
      userId,
      tokenHash,
      csrfTokenHash,
      expiresAt,
      userAgent,
      ipAddress
    }) {
      const now = new Date();
      const session = {
        id: `ses_${randomUUID()}`,
        tokenHash,
        csrfTokenHash,
        userId,
        expiresAt,
        lastActiveAt: now,
        userAgent: userAgent ?? null,
        ipAddress: ipAddress ?? null,
        createdAt: now
      };

      sessionsById.set(session.id, session);
      sessionsByTokenHash.set(tokenHash, session);

      return { id: session.id, expiresAt: session.expiresAt };
    },

    async findSessionWithUserByTokenHash(tokenHash) {
      const session = sessionsByTokenHash.get(tokenHash);
      if (!session) return null;
      const user = usersById.get(session.userId);
      if (!user) return null;
      return {
        id: session.id,
        userId: session.userId,
        csrfTokenHash: session.csrfTokenHash,
        expiresAt: session.expiresAt,
        user: selectPublicUser(user)
      };
    },

    async updateSessionCsrfToken(sessionId, csrfTokenHash) {
      const session = sessionsById.get(sessionId);
      if (!session) {
        const error = new Error("Session not found");
        error.code = "P2025";
        throw error;
      }
      session.csrfTokenHash = csrfTokenHash;
      session.lastActiveAt = new Date();
      return { id: session.id };
    },

    async deleteSessionById(sessionId) {
      const session = sessionsById.get(sessionId);
      if (!session) return;
      sessionsById.delete(sessionId);
      sessionsByTokenHash.delete(session.tokenHash);
    }
  };
}

function extractCookieValue(setCookieHeaders, cookieName) {
  for (const header of setCookieHeaders) {
    if (header.startsWith(`${cookieName}=`)) {
      const [pair] = header.split(";");
      return pair.slice(cookieName.length + 1);
    }
  }
  return null;
}

function getSetCookies(response) {
  if (typeof response.headers.getSetCookie === "function") {
    return response.headers.getSetCookie();
  }
  const single = response.headers.get("set-cookie");
  return single ? [single] : [];
}

async function startTestServer(options = {}) {
  const repo = options.authRepo ?? createInMemoryAuthRepository();
  const app = createApp({
    authRepo: repo,
    corsOrigins: ["http://localhost:5173"],
    enableRequestLogger: false,
    rateLimitConfig: options.rateLimitConfig ?? {
      windowMs: 60_000,
      authMax: 100,
      generalMax: 200
    }
  });

  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });

  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    repo,
    baseUrl,
    close: () =>
      new Promise((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      )
  };
}

describe("Phase 2 Authentication & Security API", () => {
  let ctx;

  before(async () => {
    ctx = await startTestServer();
  });

  after(async () => {
    await ctx.close();
  });

  test("health endpoint stays publicly accessible", async () => {
    const res = await fetch(`${ctx.baseUrl}${API_ROUTES.HEALTH}`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.status, "ok");
  });

  test("registers a new user with Argon2id hash, HTTP-only cookie, and CSRF token", async () => {
    const res = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_REGISTER}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:5173"
      },
      body: JSON.stringify({
        name: "Asha Rao",
        email: "  Asha@Example.COM  ",
        password: "StrongPassword123"
      })
    });

    assert.equal(res.status, 201);
    const setCookies = getSetCookies(res);
    const sessionHeader = setCookies.find((c) =>
      c.startsWith(`${SESSION_COOKIE_NAME}=`)
    );
    assert.ok(sessionHeader, "Expected session cookie to be set");
    assert.match(sessionHeader, /HttpOnly/i);
    assert.match(sessionHeader, /SameSite=Lax/i);

    const rawSessionToken = extractCookieValue(setCookies, SESSION_COOKIE_NAME);
    assert.ok(rawSessionToken && rawSessionToken.length >= 32);

    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.user.name, "Asha Rao");
    assert.equal(body.data.user.email, "asha@example.com");
    assert.equal("passwordHash" in body.data.user, false);
    assert.equal("password" in body.data.user, false);
    assert.ok(body.data.csrfToken);

    // Ensure DB stores Argon2id hash (never plaintext) and SHA-256 tokenHash.
    const storedUser = ctx.repo._state.usersByEmail.get("asha@example.com");
    assert.ok(storedUser);
    assert.match(storedUser.passwordHash, /^\$argon2id\$/);
    assert.notEqual(storedUser.passwordHash, "StrongPassword123");

    const storedSession = ctx.repo._state.sessionsByTokenHash.get(
      hashToken(rawSessionToken)
    );
    assert.ok(storedSession, "Expected hashed session token in database");
    assert.equal(
      ctx.repo._state.sessionsByTokenHash.has(rawSessionToken),
      false,
      "Raw session token must never be stored in database"
    );
  });

  test("rejects duplicate email registration (case-insensitive)", async () => {
    const res = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_REGISTER}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Asha Duplicate",
        email: "asha@example.com",
        password: "AnotherPassword123"
      })
    });

    assert.equal(res.status, 409);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.equal(body.error.code, "EMAIL_ALREADY_EXISTS");
  });

  test("rejects missing and invalid inputs on registration and login", async () => {
    const badRegister = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_REGISTER}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "A",
        email: "not-an-email",
        password: "weak"
      })
    });

    assert.equal(badRegister.status, 400);
    const regBody = await badRegister.json();
    assert.equal(regBody.error.code, "VALIDATION_ERROR");
    assert.ok(regBody.error.details.length >= 3);
    assert.equal(JSON.stringify(regBody).includes("weak"), false);

    const badLogin = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_LOGIN}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({})
    });

    assert.equal(badLogin.status, 400);
    const loginBody = await badLogin.json();
    assert.equal(loginBody.error.code, "VALIDATION_ERROR");
  });

  test("rejects unauthorized requests without valid session cookie", async () => {
    const meNoCookie = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_ME}`);
    assert.equal(meNoCookie.status, 401);

    const meBadCookie = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_ME}`, {
      headers: {
        Cookie: `${SESSION_COOKIE_NAME}=invalid-nonexistent-session-token-value`
      }
    });
    assert.equal(meBadCookie.status, 401);

    const csrfNoCookie = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_CSRF}`);
    assert.equal(csrfNoCookie.status, 401);
  });

  test("logs in with valid credentials and returns identical 401 for invalid credentials", async () => {
    const wrongPass = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_LOGIN}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "asha@example.com",
        password: "WrongPassword999"
      })
    });
    const unknownEmail = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_LOGIN}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "nobody@example.com",
        password: "WrongPassword999"
      })
    });

    assert.equal(wrongPass.status, 401);
    assert.equal(unknownEmail.status, 401);
    const wrongPassBody = await wrongPass.json();
    const unknownEmailBody = await unknownEmail.json();
    assert.equal(wrongPassBody.error.message, unknownEmailBody.error.message);

    const loginRes = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_LOGIN}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "ASHA@example.com",
        password: "StrongPassword123"
      })
    });

    assert.equal(loginRes.status, 200);
    const token = extractCookieValue(getSetCookies(loginRes), SESSION_COOKIE_NAME);
    const loginBody = await loginRes.json();
    assert.equal(loginBody.data.user.email, "asha@example.com");
    assert.equal("passwordHash" in loginBody.data.user, false);

    const meRes = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_ME}`, {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${token}` }
    });
    assert.equal(meRes.status, 200);
    const meBody = await meRes.json();
    assert.equal(meBody.data.user.email, "asha@example.com");
    assert.equal("passwordHash" in meBody.data.user, false);
  });

  test("enforces CSRF token and origin checks, and enforces user isolation", async () => {
    const userARes = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_LOGIN}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "asha@example.com",
        password: "StrongPassword123"
      })
    });
    const tokenA = extractCookieValue(getSetCookies(userARes), SESSION_COOKIE_NAME);
    const bodyA = await userARes.json();

    const userBRes = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_REGISTER}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Vikram Nair",
        email: "vikram@example.com",
        password: "SecurePassword456"
      })
    });
    const tokenB = extractCookieValue(getSetCookies(userBRes), SESSION_COOKIE_NAME);
    const bodyB = await userBRes.json();

    // User isolation: each session sees only its own identity
    const meA = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_ME}`, {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${tokenA}` }
    });
    const meB = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_ME}`, {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${tokenB}` }
    });
    assert.equal((await meA.json()).data.user.id, bodyA.data.user.id);
    assert.equal((await meB.json()).data.user.id, bodyB.data.user.id);
    assert.notEqual(bodyA.data.user.id, bodyB.data.user.id);

    // Untrusted origin blocked
    const badOrigin = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_LOGOUT}`, {
      method: "POST",
      headers: {
        Origin: "https://evil.example",
        Cookie: `${SESSION_COOKIE_NAME}=${tokenA}`,
        [CSRF_HEADER_NAME]: bodyA.data.csrfToken
      }
    });
    assert.equal(badOrigin.status, 403);
    assert.equal((await badOrigin.json()).error.code, "CSRF_ORIGIN_MISMATCH");

    // Missing CSRF token blocked
    const missingCsrf = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_LOGOUT}`, {
      method: "POST",
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${tokenA}` }
    });
    assert.equal(missingCsrf.status, 403);
    assert.equal((await missingCsrf.json()).error.code, "INVALID_CSRF_TOKEN");

    // Cross-user CSRF token blocked
    const crossUserCsrf = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_LOGOUT}`, {
      method: "POST",
      headers: {
        Cookie: `${SESSION_COOKIE_NAME}=${tokenA}`,
        [CSRF_HEADER_NAME]: bodyB.data.csrfToken
      }
    });
    assert.equal(crossUserCsrf.status, 403);

    // Valid logout for User A invalidates only User A's session
    const logoutA = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_LOGOUT}`, {
      method: "POST",
      headers: {
        Origin: "http://localhost:5173",
        Cookie: `${SESSION_COOKIE_NAME}=${tokenA}`,
        [CSRF_HEADER_NAME]: bodyA.data.csrfToken
      }
    });
    assert.equal(logoutA.status, 200);
    const clearedCookie = getSetCookies(logoutA).find((c) =>
      c.startsWith(`${SESSION_COOKIE_NAME}=`)
    );
    assert.ok(clearedCookie);

    const meAAfterLogout = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_ME}`, {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${tokenA}` }
    });
    assert.equal(meAAfterLogout.status, 401);

    const meBStillActive = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_ME}`, {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${tokenB}` }
    });
    assert.equal(meBStillActive.status, 200);
  });

  test("expires stale sessions and deletes them from database", async () => {
    const loginRes = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_LOGIN}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "vikram@example.com",
        password: "SecurePassword456"
      })
    });
    const rawToken = extractCookieValue(
      getSetCookies(loginRes),
      SESSION_COOKIE_NAME
    );
    const tokenHash = hashToken(rawToken);
    const storedSession = ctx.repo._state.sessionsByTokenHash.get(tokenHash);
    assert.ok(storedSession);

    // Force session expiration in the past
    storedSession.expiresAt = new Date(Date.now() - 10_000);

    const res = await fetch(`${ctx.baseUrl}${API_ROUTES.AUTH_ME}`, {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${rawToken}` }
    });
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.error.code, "SESSION_EXPIRED");
    assert.equal(
      ctx.repo._state.sessionsByTokenHash.has(tokenHash),
      false,
      "Expired session must be removed from database"
    );
  });

  test("rate limits repeated failed login attempts with HTTP 429", async () => {
    const limited = await startTestServer({
      rateLimitConfig: {
        windowMs: 60_000,
        authMax: 3,
        generalMax: 50
      }
    });

    try {
      for (let i = 0; i < 3; i += 1) {
        const res = await fetch(`${limited.baseUrl}${API_ROUTES.AUTH_LOGIN}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: "unknown@example.com",
            password: "WrongPassword123"
          })
        });
        assert.equal(res.status, 401);
      }

      const blocked = await fetch(`${limited.baseUrl}${API_ROUTES.AUTH_LOGIN}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "unknown@example.com",
          password: "WrongPassword123"
        })
      });
      assert.equal(blocked.status, 429);
      const body = await blocked.json();
      assert.equal(body.error.code, "RATE_LIMIT_EXCEEDED");
    } finally {
      await limited.close();
    }
  });
});
