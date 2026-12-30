import type {
  JsonImportPreview,
  JsonImportResult,
} from "@contracts/account-file"
import { api, throwApiError } from "@/api/client"

/** The JSON file with every measurement, goal and daily water total of the account. */
export async function exportAccountFile(): Promise<Blob> {
  const response = await api("/api/export/json", { method: "GET" })

  if (!response.ok) {
    await throwApiError(response, "EXPORT_JSON_FAILED")
  }

  return response.blob()
}

/** Sends the file as it is: the server reads and validates it. */
async function postFile<T>(path: string, file: File): Promise<T> {
  const response = await api(path, {
    body: file,
    headers: { "content-type": "application/json" },
    method: "POST",
  })

  if (!response.ok) {
    await throwApiError(response, "IMPORT_JSON_FAILED")
  }

  return (await response.json()) as T
}

/** Validates the file on the server without writing anything. */
export function previewAccountFile(file: File): Promise<JsonImportPreview> {
  return postFile("/api/import/json/preview", file)
}

export function importAccountFile(file: File): Promise<JsonImportResult> {
  return postFile("/api/import/json", file)
}
