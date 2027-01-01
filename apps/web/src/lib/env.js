import { DEFAULT_API_PORT } from "@my-finance/shared";

const rawApiUrl =
  import.meta.env.VITE_API_URL || `http://localhost:${DEFAULT_API_PORT}`;

export const webEnv = Object.freeze({
  apiUrl: rawApiUrl.replace(/\/+$/, "")
});
