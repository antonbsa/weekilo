import type { ReactNode } from "react"
import { DownloadSimple } from "@phosphor-icons/react/dist/csr/DownloadSimple"
import { Export } from "@phosphor-icons/react/dist/csr/Export"

import { BusyLabel } from "@/components/busy-button"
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

/** The settings rows that take the account's data out as a file in `format`: one downloads it and, where the browser can, one opens the share sheet. */
export function ExportRows({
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
    <>
      <SettingsRow
        disabled={disabled}
        icon={<DownloadSimple />}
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
        <SettingsRow
          disabled={disabled}
          icon={<Export />}
          label={
            <BusyLabel
              busy={isSharing}
              busyLabel={t("settings.data.sharing")}
              className="justify-items-start"
            >
              {t(LABEL_KEYS[format].share)}
            </BusyLabel>
          }
          onClick={() => share.mutate()}
        />
      ) : null}
    </>
  )
}
