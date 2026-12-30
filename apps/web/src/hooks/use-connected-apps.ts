import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { listConnectedApps, revokeConnectedApp } from "@/api/connected-apps"
import { queryKeys } from "@/api/query-keys"
import type { ConnectedApp } from "@contracts/connected-apps"

export function useConnectedApps() {
  return useQuery({
    queryFn: listConnectedApps,
    queryKey: queryKeys.connectedApps,
  })
}

/** Ends a connection by id and takes it off the list. */
export function useRevokeConnectedApp() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: revokeConnectedApp,
    // It may have ended on its own, which the list on screen doesn't know.
    onError: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.connectedApps }),
    onSuccess: async (_, id) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.connectedApps })
      // Not refetched: KV can still list a connection for a minute after it ends.
      queryClient.setQueryData<ConnectedApp[]>(
        queryKeys.connectedApps,
        (apps) => apps?.filter((app) => app.id !== id),
      )
    },
  })
}
