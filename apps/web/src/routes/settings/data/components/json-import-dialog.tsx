import type { JsonImportPreview } from "@contracts/account-file"
import { useLanguage } from "@/hooks/use-language"
import { useUnits } from "@/hooks/use-units"
import { formatDisplayDateFromIso, toIsoDate } from "@/lib/date-format"
import {
  ImportCount,
  ImportDetailRow,
  ImportDialog,
} from "@/routes/settings/data/components/import-dialog"
import { hasSomethingToImport } from "@/routes/settings/data/lib/json-import-summary"
import { goalTargetSummary } from "@/routes/settings/lib/goal-summary"

type JsonImportDialogProps = {
  isImporting: boolean
  onCancel: () => void
  onConfirm: () => void
  preview: JsonImportPreview | null
}

/** What the JSON import would add, replace and ignore, shown before anything is written. */
export function JsonImportDialog({
  isImporting,
  onCancel,
  onConfirm,
  preview,
}: JsonImportDialogProps) {
  const { t } = useLanguage()

  return (
    <ImportDialog
      action={
        preview && hasSomethingToImport(preview)
          ? { label: t("settings.import.confirm"), onConfirm }
          : null
      }
      isImporting={isImporting}
      onCancel={onCancel}
      title={t("settings.data.importJson")}
    >
      {preview && <JsonImportSummary preview={preview} />}
    </ImportDialog>
  )
}

function JsonImportSummary({ preview }: { preview: JsonImportPreview }) {
  const { language, t } = useLanguage()
  const units = useUnits()
  const { goals, measurements, waterLogs } = preview
  const formatDate = (date: string) => formatDisplayDateFromIso(language, date)
  const datesDetail = (dates: string[]) => ({
    count: t("settings.import.dates", { count: dates.length }),
    items: dates.map((date) => ({ key: date, label: formatDate(date) })),
  })
  const details = [
    {
      ...datesDetail(measurements.replacedDates),
      subtitle: t("settings.importJson.replacedDates.subtitle"),
      title: t("settings.importJson.replacedDates.title"),
    },
    {
      count: t("settings.importJson.goals", { count: goals.ignored.length }),
      items: goals.ignored.map((goal) => ({
        key: goal.startDate,
        label: goalTargetSummary(language, goal, t, units),
        value:
          goal.endDate === null
            ? t("settings.importJson.goalSince", {
                from: formatDate(goal.startDate),
              })
            : t("settings.importJson.goalPeriod", {
                from: formatDate(goal.startDate),
                to: formatDate(goal.endDate),
              }),
      })),
      subtitle: t("settings.importJson.ignoredGoals.subtitle"),
      title: t("settings.importJson.ignoredGoals.title"),
    },
    {
      ...datesDetail(waterLogs.refusedDates),
      subtitle: t("settings.importJson.refusedWater.subtitle"),
      title: t("settings.importJson.refusedWater.title"),
    },
  ].filter(({ items }) => items.length > 0)

  return (
    <>
      <p className="text-xs text-muted-foreground">
        {t("settings.importJson.exportedAt", {
          exportedOn: formatDate(toIsoDate(new Date(preview.exportedAt))),
        })}
        {!hasSomethingToImport(preview) &&
          ` ${t("settings.importJson.nothingNew")}`}
      </p>

      <dl className="grid grid-cols-2 gap-2">
        <ImportCount
          label={t("settings.importJson.countDaysCreated")}
          value={measurements.created}
        />
        <ImportCount
          label={t("settings.importJson.countDaysReplaced")}
          value={measurements.replacedDates.length}
        />
        <ImportCount
          label={t("settings.importJson.countGoalsCreated")}
          value={goals.created}
        />
        <ImportCount
          label={t("settings.importJson.countGoalsIgnored")}
          value={goals.ignored.length}
        />
        <ImportCount
          label={t("settings.importJson.countLogsCreated")}
          value={waterLogs.created}
        />
        <ImportCount
          label={t("settings.importJson.countLogsStored")}
          value={waterLogs.alreadyStored}
        />
      </dl>

      {details.length > 0 && (
        <ul className="divide-y divide-border overflow-hidden rounded-lg bg-muted">
          {details.map(({ count, ...detail }) => (
            <li key={detail.title}>
              <ImportDetailRow count={count} detail={detail}>
                <strong>{detail.title}</strong>
              </ImportDetailRow>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
