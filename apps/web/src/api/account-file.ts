import { api, throwApiError } from "@/api/client"

/** The JSON file with every measurement, goal and water log of the account. */
export async function exportAccountFile(): Promise<Blob> {
  const response = await api("/api/export/json", { method: "GET" })

  if (!response.ok) {
    await throwApiError(response, "EXPORT_JSON_FAILED")
  }

  return response.blob()
}
