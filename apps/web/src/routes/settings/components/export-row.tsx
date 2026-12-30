import type { ReactNode } from "react"
import { Export } from "@phosphor-icons/react/dist/csr/Export"

import { BusyLabel } from "@/components/busy-button"
import { IconButton } from "@/components/ui/icon-button"
import { Spinner } from "@/components/ui/spinner"
import {
  canShareExport,
  useDownloadExport,
  useIsExporting,
  useShareExport,
  type ExportFormat,
} from "@/hooks/use-export"
import { useLanguage } from "@/hooks/use-language"
import { useOnlineStatus } from "@/hooks/use-online-status"
import { SettingsRow } from "@/routes/settings/components/settings-row"

const LABEL_KEYS = {
  csv: { download: "settings.data.download", share: "settings.data.shareCsv" },
  json: {
    download: "settings.data.downloadJson",
    share: "settings.data.shareJson",
  },
} as const satisfies Record<ExportFormat, Record<string, string>>

/** A settings row that downloads the account's data as a file in `format`, with a share button where the browser can share it. */
export function ExportRow({
  format,
  note,
}: {
  format: ExportFormat
  note?: ReactNode
}) {
  const online = useOnlineStatus()
  const { t } = useLanguage()
  const download = useDownloadExport(format)
  const share = useShareExport(format)
  const isDownloading = useIsExporting(format, "download")
  const isSharing = useIsExporting(format, "share")
  const disabled = !online || isDownloading || isSharing

  return (
    <div className="flex items-center">
      <SettingsRow
        disabled={disabled}
        label={
          <BusyLabel
            busy={isDownloading}
            busyLabel={t("settings.data.downloading")}
            className="justify-items-start"
          >
            {t(LABEL_KEYS[format].download)}
          </BusyLabel>
        }
        note={note}
        onClick={() => download.mutate()}
      />
      {canShareExport(format) ? (
        <IconButton
          aria-busy={isSharing}
          aria-label={t(LABEL_KEYS[format].share)}
          className="-mr-3"
          disabled={disabled}
          onClick={() => share.mutate()}
        >
          {isSharing ? <Spinner /> : <Export aria-hidden weight="bold" />}
        </IconButton>
      ) : null}
    </div>
  )
}
