import { useMutation, useQueryClient } from "@tanstack/react-query"

import { importAccountFile, previewAccountFile } from "@/api/account-file"
import { invalidateMeasurementData, queryKeys } from "@/api/query-keys"
import { DATA_TRANSFER_KEY } from "@/hooks/use-data-transfer"

/** Validates a JSON export on the server without writing anything. */
export function usePreviewAccountFile() {
  return useMutation({
    mutationFn: previewAccountFile,
    mutationKey: [DATA_TRANSFER_KEY],
  })
}

/** Imports a JSON export; stays pending until every screen it reaches is refreshed. */
export function useImportAccountFile() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (file: File) => {
      const result = await importAccountFile(file)

      await Promise.all([
        invalidateMeasurementData(queryClient),
        queryClient.invalidateQueries({ queryKey: queryKeys.goal }),
        queryClient.invalidateQueries({ queryKey: queryKeys.water }),
      ])

      return result
    },
    mutationKey: [DATA_TRANSFER_KEY],
  })
}
