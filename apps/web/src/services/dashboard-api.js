import { API_ROUTES } from "@my-finance/shared";
import { requestJson } from "@/lib/api-client.js";

export async function fetchDashboardOverview(query = {}, signal) {
  const params = new URLSearchParams();
  if (query.preset) params.set("preset", query.preset);
  if (query.preset === "custom") {
    if (query.startDate) params.set("startDate", query.startDate);
    if (query.endDate) params.set("endDate", query.endDate);
  }
  const suffix = params.toString() ? `?${params.toString()}` : "";
  return requestJson(`${API_ROUTES.DASHBOARD_OVERVIEW}${suffix}`, {
    method: "GET",
    signal
  });
}
