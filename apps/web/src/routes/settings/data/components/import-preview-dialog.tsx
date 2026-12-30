import { useLanguage } from "@/hooks/use-language"
import type { CsvImportPreview } from "@contracts/measurements"
import { formatDisplayDateFromIso } from "@/lib/date-format"
import {
  ImportCount,
  ImportDetailRow,
  ImportDialog,
} from "@/routes/settings/data/components/import-dialog"
import {
  getImportAction,
  groupImportErrors,
} from "@/routes/settings/data/lib/csv-import-summary"

type ImportPreviewDialogProps = {
  isImporting: boolean
  onCancel: () => void
  onConfirm: (skipInvalid: boolean) => void
  preview: CsvImportPreview | null
}

/** What the CSV import would do, shown before anything is written. */
export function ImportPreviewDialog({
  isImporting,
  onCancel,
  onConfirm,
  preview,
}: ImportPreviewDialogProps) {
  const { language, t } = useLanguage()
  const action = preview ? getImportAction(preview, t) : null

  return (
    <ImportDialog
      action={
        action && {
          label: action.label,
          onConfirm: () => onConfirm(action.skipInvalid),
        }
      }
      isImporting={isImporting}
      onCancel={onCancel}
      title={t("settings.import.title")}
    >
      {preview && (
        <>
          <p className="text-xs text-muted-foreground">
            {preview.period
              ? t("settings.import.period", {
                  from: formatDisplayDateFromIso(language, preview.period.from),
                  to: formatDisplayDateFromIso(language, preview.period.to),
                })
              : t("settings.import.noValid")}
          </p>

          <dl className="grid grid-cols-2 gap-2">
            <ImportCount
              label={t("settings.import.countCreated")}
              value={preview.counts.created}
            />
            <ImportCount
              label={t("settings.import.countUpdated")}
              value={preview.counts.updated}
            />
            <ImportCount
              label={t("settings.import.countNoMeasurement")}
              value={preview.counts.noMeasurement}
            />
            <ImportCount
              label={t("settings.import.countInvalid")}
              value={preview.counts.invalid}
            />
          </dl>

          {preview.ignoredColumns.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {t("settings.import.ignoredColumns", {
                columns: preview.ignoredColumns.join(", "),
              })}
            </p>
          )}

          {preview.updatedDates.length > 0 && (
            <ul className="divide-y divide-border overflow-hidden rounded-lg bg-muted">
              <li>
                <ImportDetailRow
                  count={t("settings.import.dates", {
                    count: preview.updatedDates.length,
                  })}
                  detail={{
                    items: preview.updatedDates.map((date) => ({
                      key: date,
                      label: formatDisplayDateFromIso(language, date),
                    })),
                    subtitle: t("settings.import.updatedDates.subtitle"),
                    title: t("settings.import.updatedDates.title"),
                  }}
                >
                  <strong>{t("settings.import.updatedDates.title")}</strong>
                </ImportDetailRow>
              </li>
            </ul>
          )}
          {preview.invalidRows.length > 0 && (
            <section aria-labelledby="import-invalid-heading">
              <h3
                className="mb-2 text-base font-semibold"
                id="import-invalid-heading"
              >
                {t("settings.import.invalidRows.title")}
              </h3>
              <ul className="divide-y divide-border overflow-hidden rounded-lg bg-muted">
                {groupImportErrors(language, preview.invalidRows).map(
                  ({ errors, hint, key, title }) => (
                    <li key={key}>
                      <ImportDetailRow
                        count={t("settings.import.rows", {
                          count: errors.length,
                        })}
                        detail={{
                          items: errors.map((error, index) => ({
                            key: `${error.row}-${index}`,
                            label: t("settings.import.row", {
                              row: error.row,
                            }),
                            value: error.value,
                          })),
                          subtitle: hint,
                          title,
                        }}
                      >
                        <strong>{title}</strong>
                        {hint && (
                          <span className="text-xs text-destructive">
                            {hint}
                          </span>
                        )}
                      </ImportDetailRow>
                    </li>
                  ),
                )}
              </ul>
            </section>
          )}
        </>
      )}
    </ImportDialog>
  )
}
