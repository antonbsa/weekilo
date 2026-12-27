import { describe, expect, it } from "vitest"

import {
  formatImportResultMessage,
  getImportAction,
  groupImportErrors,
} from "../../apps/web/src/routes/settings/data/lib/csv-import-summary"
import { translate, type Translate } from "../../domain/messages"
import type { Language } from "../../contracts/auth"
import type {
  CsvImportPreview,
  CsvImportRowError,
  CsvRowErrorCode,
} from "../../contracts/measurements"

const t: Translate = (key, params) => translate("pt-BR", key, params)

const preview: CsvImportPreview = {
  counts: { created: 0, invalid: 0, noMeasurement: 0, updated: 0 },
  ignoredColumns: [],
  invalidRows: [],
  period: null,
  updatedDates: [],
}

describe("formatImportResultMessage", () => {
  it("reports the total with new and updated counts", () => {
    expect(
      formatImportResultMessage(
        { created: 3, skippedInvalid: 0, updated: 2 },
        t,
      ),
    ).toBe("5 medidas importadas (3 novas, 2 atualizadas)")
  })

  it("uses the singular and appends the skipped invalid rows", () => {
    expect(
      formatImportResultMessage(
        { created: 1, skippedInvalid: 1, updated: 0 },
        t,
      ),
    ).toBe("1 medida importada (1 nova, 0 atualizadas) · 1 inválida pulada")
    expect(
      formatImportResultMessage(
        { created: 0, skippedInvalid: 4, updated: 2 },
        t,
      ),
    ).toBe(
      "2 medidas importadas (0 novas, 2 atualizadas) · 4 inválidas puladas",
    )
  })
})

describe("getImportAction", () => {
  it("confirms when every row is valid", () => {
    expect(
      getImportAction(
        {
          ...preview,
          counts: { ...preview.counts, created: 2 },
        },
        t,
      ),
    ).toEqual({ label: "Importar", skipInvalid: false })
  })

  it("offers to skip invalid rows when there are some", () => {
    expect(
      getImportAction(
        {
          ...preview,
          counts: { ...preview.counts, invalid: 1, updated: 2 },
        },
        t,
      ),
    ).toEqual({ label: "Pular inválidas e importar", skipInvalid: true })
  })

  it("hides the action when nothing would be written", () => {
    expect(
      getImportAction(
        {
          ...preview,
          counts: { ...preview.counts, invalid: 3, noMeasurement: 1 },
        },
        t,
      ),
    ).toBeNull()
  })
})

describe("groupImportErrors", () => {
  const error = (
    code: CsvRowErrorCode,
    column: string,
    row: number,
    params?: CsvImportRowError["params"],
  ): CsvImportRowError => ({
    code,
    column,
    message: "",
    params,
    row,
    value: "",
  })

  const read = (language: Language, ...errors: CsvImportRowError[]) =>
    groupImportErrors(language, errors).map(({ errors, hint, title }) => [
      title,
      hint,
      errors.map(({ row }) => row),
    ])

  it("groups by column, code and params in file order, keeping every row", () => {
    expect(
      read(
        "pt-BR",
        error("DATE_INVALID", "Data", 2),
        error("NUMBER_INVALID", "Sono", 2),
        error("DATE_INVALID", "Data", 3),
        error("NUMBER_INVALID", "Cintura", 4),
        error("DATE_REPEATED", "Data", 5, { row: 2 }),
        error("DATE_REPEATED", "Data", 6, { row: 4 }),
        error("DATE_REPEATED", "Data", 7, { row: 2 }),
      ),
    ).toEqual([
      ["Data inválida", "Use DD/MM/AAAA ou AAAA-MM-DD.", [2, 3]],
      [
        "Sono: número inválido",
        "Use apenas dígitos, com ponto ou vírgula decimal.",
        [2],
      ],
      [
        "Cintura: número inválido",
        "Use apenas dígitos, com ponto ou vírgula decimal.",
        [4],
      ],
      ["Data repetida", "Já aparece na linha 2.", [5, 7]],
      ["Data repetida", "Já aparece na linha 4.", [6]],
    ])
  })

  it("names the column and the limits in the account's language", () => {
    const outOfRange = error("INTEGER_OUT_OF_RANGE", "energy", 2, {
      max: 5,
      min: 1,
    })

    expect(read("en", outOfRange)).toEqual([
      ["energy: out of range", "Use a whole number from 1 to 5.", [2]],
    ])
    expect(read("es", outOfRange)).toEqual([
      ["energy: fuera del límite", "Usa un número entero de 1 a 5.", [2]],
    ])
  })

  it("has no hint when the title says it all", () => {
    expect(read("en", error("WEIGHT_REQUIRED", "Peso", 2))).toEqual([
      ["Weight required", null, [2]],
    ])
  })
})
