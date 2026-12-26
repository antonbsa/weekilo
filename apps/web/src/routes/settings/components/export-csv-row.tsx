import type { ReactNode } from "react"

import { BusyLabel } from "@/components/busy-button"
import { useLanguage } from "@/hooks/use-language"
import {
  useExportMeasurementsCsv,
  useIsExportingMeasurementsCsv,
} from "@/hooks/use-measurements"
import { useOnlineStatus } from "@/hooks/use-online-status"
import { SettingsRow } from "@/routes/settings/components/settings-row"

/** A settings row that downloads every measurement as a CSV file. */
export function ExportCsvRow({ note }: { note?: ReactNode }) {
  const online = useOnlineStatus()
  const { t } = useLanguage()
  const { mutate } = useExportMeasurementsCsv()
  const isExporting = useIsExportingMeasurementsCsv()

  return (
    <SettingsRow
      disabled={!online || isExporting}
      label={
        <BusyLabel
          busy={isExporting}
          busyLabel={t("settings.data.exporting")}
          className="justify-items-start"
        >
          {t("settings.data.export")}
        </BusyLabel>
      }
      note={note}
      onClick={() => mutate()}
    />
  )
}
