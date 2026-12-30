import { useIsMutating } from "@tanstack/react-query"

/** Starts the mutation key of everything that moves the account's data in or out as a file. */
export const DATA_TRANSFER_KEY = "data-transfer"

/** Whether an export, an import or an import preview runs, started from any screen. */
export function useIsTransferringData() {
  return useIsMutating({ mutationKey: [DATA_TRANSFER_KEY] }) > 0
}
