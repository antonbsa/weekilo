import type {
  ConnectedApp,
  ConnectedAppListResponse,
} from "@contracts/connected-apps"
import { request } from "@/api/client"

export async function listConnectedApps(): Promise<ConnectedApp[]> {
  const payload = await request<ConnectedAppListResponse>(
    "/api/connected-apps",
    { method: "GET" },
    "LOAD_CONNECTED_APPS_FAILED",
  )

  return payload.items
}

export async function revokeConnectedApp(id: string): Promise<void> {
  await request<unknown>(
    `/api/connected-apps/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    "REVOKE_CONNECTED_APP_FAILED",
  )
}
