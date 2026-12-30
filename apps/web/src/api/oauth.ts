import type {
  ConsentDecisionRequest,
  ConsentDecisionResponse,
  ConsentResponse,
} from "@contracts/oauth"
import { request } from "@/api/client"

/** `search` is the authorization request the connecting app opened the page with. */
export function openConsent(search: string): Promise<ConsentResponse> {
  return request<ConsentResponse>(
    `/api/oauth/consent${search}`,
    { method: "GET" },
    "LOAD_CONSENT_FAILED",
  )
}

export function decideConsent(
  decision: ConsentDecisionRequest,
): Promise<ConsentDecisionResponse> {
  return request<ConsentDecisionResponse>(
    "/api/oauth/consent",
    { json: decision, method: "POST" },
    "SAVE_CONSENT_FAILED",
  )
}
