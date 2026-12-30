import { useIsMutating, useMutation } from "@tanstack/react-query"

import { exportAccountFile } from "@/api/account-file"
import { exportMeasurementsCsv } from "@/api/measurements"
import { useLanguage } from "@/hooks/use-language"
import { useToast } from "@/hooks/use-toast"
import { formatApiErrorMessage } from "@/lib/error-text"

const EXPORTS = {
  csv: {
    fetchFile: exportMeasurementsCsv,
    fileName: "weekilo-measurements.csv",
    successKey: "settings.data.exported",
  },
  json: {
    fetchFile: exportAccountFile,
    fileName: "weekilo-export.json",
    successKey: "settings.data.exportedJson",
  },
} as const

export type ExportFormat = keyof typeof EXPORTS

const EXPORT_KEY = "export"

/** Downloads the account's data as a file, even after the user left the screen. */
export function useExport(format: ExportFormat) {
  const { language, t } = useLanguage()
  const toast = useToast()
  const { fetchFile, fileName, successKey } = EXPORTS[format]

  return useMutation({
    mutationFn: fetchFile,
    mutationKey: [EXPORT_KEY, format],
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

/** Whether an export runs, started from any screen; of any format without `format`. */
export function useIsExporting(format?: ExportFormat) {
  return (
    useIsMutating({
      mutationKey: format ? [EXPORT_KEY, format] : [EXPORT_KEY],
    }) > 0
  )
}
