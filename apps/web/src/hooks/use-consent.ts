import { useMutation, useQuery } from "@tanstack/react-query"

import { decideConsent, openConsent } from "@/api/oauth"
import { queryKeys } from "@/api/query-keys"

/** Each load opens a new single-use consent on the server, so it loads once and is never kept. */
export function useConsent(search: string) {
  return useQuery({
    gcTime: 0,
    queryFn: () => openConsent(search),
    queryKey: queryKeys.consent(search),
    refetchOnReconnect: false,
    staleTime: Infinity,
  })
}

export function useDecideConsent() {
  return useMutation({ mutationFn: decideConsent })
}
