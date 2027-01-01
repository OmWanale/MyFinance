import { SESSION_COOKIE_NAME } from "@my-finance/shared";
import { env } from "../config/env.js";

function getBaseCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: env.cookieSecure,
    path: "/"
  };
}

export function setSessionCookie(res, rawSessionToken, maxAgeMs = env.sessionTtlMs) {
  res.cookie(SESSION_COOKIE_NAME, rawSessionToken, {
    ...getBaseCookieOptions(),
    maxAge: maxAgeMs
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE_NAME, getBaseCookieOptions());
}
