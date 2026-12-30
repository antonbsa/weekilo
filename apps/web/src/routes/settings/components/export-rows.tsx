import type { ReactNode } from "react"
import { DownloadSimple } from "@phosphor-icons/react/dist/csr/DownloadSimple"
import { Export } from "@phosphor-icons/react/dist/csr/Export"

import { useIsTransferringData } from "@/hooks/use-data-transfer"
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
  const isTransferring = useIsTransferringData()
  const { t } = useLanguage()
  const download = useDownloadExport(format)
  const share = useShareExport(format)
  const isDownloading = useIsExporting(format, "download")
  const isSharing = useIsExporting(format, "share")

  return (
    <>
      <SettingsRow
        busy={isDownloading}
        disabled={!online || isTransferring}
        icon={<DownloadSimple />}
        label={t(LABEL_KEYS[format].download)}
        note={note}
        onClick={() => download.mutate()}
      />
      {canShareExport(format) ? (
        <SettingsRow
          busy={isSharing}
          disabled={!online || isTransferring}
          icon={<Export />}
          label={t(LABEL_KEYS[format].share)}
          onClick={() => share.mutate()}
        />
      ) : null}
    </>
  )
}
