import { useRef, useState } from "react"
import { UploadSimple } from "@phosphor-icons/react/dist/csr/UploadSimple"

import type { JsonImportPreview } from "@contracts/account-file"
import { BusyLabel } from "@/components/busy-button"
import {
  useImportAccountFile,
  usePreviewAccountFile,
} from "@/hooks/use-account-file"
import { useLanguage } from "@/hooks/use-language"
import { useOnlineStatus } from "@/hooks/use-online-status"
import { useToast } from "@/hooks/use-toast"
import { formatApiErrorMessage } from "@/lib/error-text"
import { SettingsRow } from "@/routes/settings/components/settings-row"
import { JsonImportDialog } from "@/routes/settings/data/components/json-import-dialog"
import { formatJsonImportResult } from "@/routes/settings/data/lib/json-import-summary"

/** The row that picks a JSON export, previews it and imports it once confirmed. */
export function ImportJsonRow() {
  const online = useOnlineStatus()
  const { language, t } = useLanguage()
  const toast = useToast()
  const previewMutation = usePreviewAccountFile()
  const importMutation = useImportAccountFile()
  const [pendingImport, setPendingImport] = useState<{
    file: File
    preview: JsonImportPreview
  } | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  function handleChooseFile(file: File | undefined) {
    // Cleared so choosing the same file again still fires a change.
    if (fileInputRef.current) {
      fileInputRef.current.value = ""
    }

    if (!file) {
      return
    }

    previewMutation.mutate(file, {
      onError: (error) =>
        toast.showError(formatApiErrorMessage(language, error)),
      onSuccess: (preview) => setPendingImport({ file, preview }),
    })
  }

  function handleConfirm() {
    if (!pendingImport) {
      return
    }

    importMutation.mutate(pendingImport.file, {
      onError: (error) =>
        toast.showError(formatApiErrorMessage(language, error)),
      onSettled: () => setPendingImport(null),
      onSuccess: (result) =>
        toast.showSuccess(formatJsonImportResult(result, t)),
    })
  }

  return (
    <>
      <input
        ref={fileInputRef}
        accept=".json,application/json"
        hidden
        onChange={(event) => handleChooseFile(event.target.files?.[0])}
        type="file"
      />
      <SettingsRow
        disabled={
          !online || previewMutation.isPending || importMutation.isPending
        }
        icon={<UploadSimple />}
        label={
          <BusyLabel
            busy={previewMutation.isPending}
            busyLabel={t("settings.data.analyzing")}
            className="justify-items-start"
          >
            {t("settings.data.importJson")}
          </BusyLabel>
        }
        note={t("settings.data.importJsonNote")}
        onClick={() => fileInputRef.current?.click()}
      />
      <JsonImportDialog
        isImporting={importMutation.isPending}
        onCancel={() => setPendingImport(null)}
        onConfirm={handleConfirm}
        preview={pendingImport?.preview ?? null}
      />
    </>
  )
}
