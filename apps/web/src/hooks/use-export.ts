import { useIsMutating, useMutation } from "@tanstack/react-query"

import { exportAccountFile } from "@/api/account-file"
import { exportMeasurementsCsv } from "@/api/measurements"
import { DATA_TRANSFER_KEY } from "@/hooks/use-data-transfer"
import { useLanguage } from "@/hooks/use-language"
import { useToast } from "@/hooks/use-toast"
import { formatApiErrorMessage } from "@/lib/error-text"
import { canShareFile, shareFile } from "@/lib/share-file"

const EXPORTS = {
  csv: {
    fetchFile: exportMeasurementsCsv,
    fileName: "weekilo-measurements.csv",
    successKey: "settings.data.downloaded",
    type: "text/csv",
  },
  json: {
    fetchFile: exportAccountFile,
    fileName: "weekilo-export.json",
    successKey: "settings.data.downloadedJson",
    type: "application/json",
  },
} as const

export type ExportFormat = keyof typeof EXPORTS
type ExportAction = "download" | "share"

const EXPORT_KEY = "export"

/** Downloads the account's data as a file, even after the user left the screen. */
export function useDownloadExport(format: ExportFormat) {
  const { language, t } = useLanguage()
  const toast = useToast()
  const { fetchFile, fileName, successKey } = EXPORTS[format]

  return useMutation({
    mutationFn: fetchFile,
    mutationKey: [
      DATA_TRANSFER_KEY,
      EXPORT_KEY,
      format,
      "download" satisfies ExportAction,
    ],
    onError: (error) => toast.showError(formatApiErrorMessage(language, error)),
    onSuccess: (file) => {
      const url = URL.createObjectURL(file)
      const link = document.createElement("a")

      link.href = url
      link.download = fileName
      link.click()
      URL.revokeObjectURL(url)
      toast.showSuccess(t(successKey))
    },
  })
}

/** Hands the account's data to the device's share sheet as a file. */
export function useShareExport(format: ExportFormat) {
  const { language, t } = useLanguage()
  const toast = useToast()
  const { fetchFile, fileName, type } = EXPORTS[format]

  async function share(file: File, isRetry: boolean) {
    const result = await shareFile(file)

    if (result === "blocked" && !isRetry) {
      toast.showSuccess(t("settings.data.shareReady"), {
        label: t("settings.data.share"),
        onAction: () => share(file, true),
      })
    } else if (result !== "closed") {
      toast.showError(t("settings.data.shareFailed"))
    }
  }

  return useMutation({
    mutationFn: fetchFile,
    mutationKey: [
      DATA_TRANSFER_KEY,
      EXPORT_KEY,
      format,
      "share" satisfies ExportAction,
    ],
    onError: (error) => toast.showError(formatApiErrorMessage(language, error)),
    onSuccess: (blob) => {
      // Not returned: the export is over once the sheet has the file, however long it stays open.
      share(new File([blob], fileName, { type }), false)
    },
  })
}

export function canShareExport(format: ExportFormat): boolean {
  return canShareFile(EXPORTS[format].fileName, EXPORTS[format].type)
}

/** Whether an export runs, started from any screen; of any format or action when left out. */
export function useIsExporting(format?: ExportFormat, action?: ExportAction) {
  return (
    useIsMutating({
      mutationKey: [DATA_TRANSFER_KEY, EXPORT_KEY, format, action].filter(
        Boolean,
      ),
    }) > 0
  )
}
