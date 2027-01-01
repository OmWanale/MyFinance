import { DEFAULT_API_PORT } from "@my-finance/shared";

const configuredApiUrl = import.meta.env.VITE_API_URL?.trim();
const defaultApiUrl = import.meta.env.PROD
  ? ""
  : `http://localhost:${DEFAULT_API_PORT}`;

const rawApiUrl = configuredApiUrl || defaultApiUrl;

export const webEnv = Object.freeze({
  apiUrl: rawApiUrl.replace(/\/+$/, "")
});
