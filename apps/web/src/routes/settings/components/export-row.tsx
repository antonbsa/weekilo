import type { ReactNode } from "react"

import { BusyLabel } from "@/components/busy-button"
import {
  useExport,
  useIsExporting,
  type ExportFormat,
} from "@/hooks/use-export"
import { useLanguage } from "@/hooks/use-language"
import { useOnlineStatus } from "@/hooks/use-online-status"
import { SettingsRow } from "@/routes/settings/components/settings-row"

const LABEL_KEYS = {
  csv: "settings.data.export",
  json: "settings.data.exportJson",
} as const satisfies Record<ExportFormat, string>

/** A settings row that downloads the account's data as a file in `format`. */
export function ExportRow({
  format,
  note,
}: {
  format: ExportFormat
  note?: ReactNode
}) {
  const online = useOnlineStatus()
  const { t } = useLanguage()
  const { mutate } = useExport(format)
  const isExporting = useIsExporting(format)

  return (
    <SettingsRow
      disabled={!online || isExporting}
      label={
        <BusyLabel
          busy={isExporting}
          busyLabel={t("settings.data.exporting")}
          className="justify-items-start"
        >
          {t(LABEL_KEYS[format])}
        </BusyLabel>
      }
      note={note}
      onClick={() => mutate()}
    />
  )
}
