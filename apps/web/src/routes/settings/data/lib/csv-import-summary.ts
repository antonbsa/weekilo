import {
  translatorFor,
  type MessageKey,
  type Translate,
} from "@domain/messages"
import type { Language } from "@contracts/auth"
import type {
  CsvImportPreview,
  CsvImportResult,
  CsvImportRowError,
  CsvRowErrorCode,
} from "@contracts/measurements"
import { formatErrorParams } from "@/lib/error-text"

export type ImportErrorGroup = {
  errors: CsvImportRowError[]
  hint: string | null
  key: string
  title: string
}

/** Toast after a confirmed import, e.g. `5 medidas importadas (3 novas, 2 atualizadas) · 1 inválida pulada`. */
export function formatImportResultMessage(
  result: CsvImportResult,
  t: Translate,
): string {
  const message = t("settings.import.result", {
    created: t("settings.import.created", { count: result.created }),
    total: t("settings.import.measurements", {
      count: result.created + result.updated,
    }),
    updated: t("settings.import.updated", { count: result.updated }),
  })

  return result.skippedInvalid > 0
    ? t("settings.import.resultWithSkipped", {
        result: message,
        skipped: t("settings.import.skipped", { count: result.skippedInvalid }),
      })
    : message
}

/** The action the preview dialog offers; null when confirming would write nothing. */
export function getImportAction(
  preview: CsvImportPreview,
  t: Translate,
): { label: string; skipInvalid: boolean } | null {
  if (preview.counts.created + preview.counts.updated === 0) {
    return null
  }

  return preview.counts.invalid > 0
    ? { label: t("settings.import.skipInvalid"), skipInvalid: true }
    : { label: t("settings.import.confirm"), skipInvalid: false }
}

/** The hint under each row error's title; null for a title that needs none. */
const ROW_ERROR_HINTS = {
  DATE_INVALID: "settings.import.error.DATE_INVALID.hint",
  DATE_REPEATED: "settings.import.error.DATE_REPEATED.hint",
  DATE_REQUIRED: null,
  FLAG_INVALID: "settings.import.error.FLAG_INVALID.hint",
  INTEGER_OUT_OF_RANGE: "settings.import.error.INTEGER_OUT_OF_RANGE.hint",
  NUMBER_INVALID: "settings.import.error.NUMBER_INVALID.hint",
  OUT_OF_RANGE: "settings.import.error.OUT_OF_RANGE.hint",
  ROW_TOO_SHORT: null,
  TIMESTAMP_INVALID: null,
  WEIGHT_REQUIRED: null,
} satisfies Record<CsvRowErrorCode, MessageKey | null>

/** Groups row errors that read the same, in the order each group first appears in the file. */
export function groupImportErrors(
  language: Language,
  errors: CsvImportRowError[],
): ImportErrorGroup[] {
  const t = translatorFor(language)
  const groups = new Map<string, ImportErrorGroup>()

  for (const error of errors) {
    const { code, column, params = {} } = error
    const key = JSON.stringify([column, code, params])
    const group = groups.get(key)

    if (group) {
      group.errors.push(error)
      continue
    }

    const shown = { ...formatErrorParams(language, params), column }
    const hintKey = ROW_ERROR_HINTS[code]

    groups.set(key, {
      errors: [error],
      hint: hintKey === null ? null : t(hintKey, shown),
      key,
      title: t(`settings.import.error.${code}.title`, shown),
    })
  }

  return [...groups.values()]
}
