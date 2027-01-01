import {
  API_ROUTES,
  CSRF_HEADER_NAME,
  authSessionResponseSchema,
  csrfTokenResponseSchema,
  currentUserResponseSchema,
  healthCheckResponseSchema,
  logoutResponseSchema
} from "@my-finance/shared";
import { webEnv } from "./env.js";

export class ApiError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function requestJson(path, options = {}, responseSchema = null) {
  const { headers, ...rest } = options;
  const response = await fetch(`${webEnv.apiUrl}${path}`, {
    credentials: "include",
    headers: {
      Accept: "application/json",
      ...(rest.body ? { "Content-Type": "application/json" } : {}),
      ...headers
    },
    cache: "no-store",
    ...rest
  });

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const errorObj = payload?.error;
    throw new ApiError(
      response.status,
      errorObj?.code ?? `HTTP_${response.status}`,
      errorObj?.message ?? `Request failed with HTTP ${response.status}`,
      Array.isArray(errorObj?.details) ? errorObj.details : []
    );
  }

  if (responseSchema) {
    const parsed = responseSchema.safeParse(payload);
    if (!parsed.success) {
      throw new ApiError(
        500,
        "INVALID_RESPONSE",
        "Received an unexpected response format from the server."
      );
    }
    return parsed.data.data;
  }

  return payload?.data ?? payload;
}

export async function fetchApiHealth(signal) {
  return requestJson(
    API_ROUTES.HEALTH,
    { method: "GET", signal },
    healthCheckResponseSchema
  );
}

export async function registerUser(credentials) {
  return requestJson(
    API_ROUTES.AUTH_REGISTER,
    {
      method: "POST",
      body: JSON.stringify(credentials)
    },
    authSessionResponseSchema
  );
}

export async function loginUser(credentials) {
  return requestJson(
    API_ROUTES.AUTH_LOGIN,
    {
      method: "POST",
      body: JSON.stringify(credentials)
    },
    authSessionResponseSchema
  );
}

export async function fetchCurrentUser(signal) {
  const data = await requestJson(
    API_ROUTES.AUTH_ME,
    { method: "GET", signal },
    currentUserResponseSchema
  );
  return data.user;
}

export async function fetchCsrfToken(signal) {
  const data = await requestJson(
    API_ROUTES.AUTH_CSRF,
    { method: "GET", signal },
    csrfTokenResponseSchema
  );
  return data.csrfToken;
}

export async function logoutUser(csrfToken) {
  return requestJson(
    API_ROUTES.AUTH_LOGOUT,
    {
      method: "POST",
      headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}
    },
    logoutResponseSchema
  );
}
