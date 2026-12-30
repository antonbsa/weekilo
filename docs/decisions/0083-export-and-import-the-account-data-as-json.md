---
status: Accepted
area: product
amends: ["0064", "0071"]
---

# 0083 — Export and Import the Account's Data as JSON

## Status

Accepted

## Context

The CSV export ([ADR 0005](0005-include-csv-export-v1.md)) is a table of measurements, made for a spreadsheet. Goals and Water logs had no way out of the app, so a user who deleted the account or moved to another one lost them. A table with one row per date has no place for a goal's validity period or for several drinks a day, and the CSV import is tolerant on purpose ([ADR 0043](0043-import-csv-by-column-name-with-validated-preview.md), [ADR 0049](0049-empty-csv-cell-keeps-the-stored-value.md)), the opposite of what restoring a copy needs.

## Decision

- **One JSON file with everything the user recorded.** It has a format `version`, the export time, and the lists of measurements, goals and Water logs. The CSV stays as it is, for spreadsheets.
- **Stored values only, in kg, cm and ml.** Hidden fields and Water logged before Water was turned off are included; derived values such as BMI are not. Goals include the ended ones, with their start references and validity periods. Water goes out as single logs, with their ids, local dates and Container names, not as daily totals.
- **Ids leave only where they help.** A Water log's id is unique per account and tells whether the account already has it, so it is kept. The ids of measurements and goals are unique across accounts, so they are left out and the import makes new ones. A measurement keeps its creation and update times.
- **A day in the file replaces the account's whole day**, empty fields included. The file is a full copy of the day, so an empty field means "not recorded", unlike an empty CSV cell.
- **A goal that overlaps one in the account is ignored**, so an import never changes the active goal. This also makes a second import of the same file add nothing.
- **A Water log the account already has is ignored**, and local dates are never recomputed. When the new logs would take a date's total below 0, none of that date's logs are added.
- **The whole file or nothing.** The app writes the file, so anything it wouldn't write means damage: one invalid value, two goals that overlap, a repeated date or log, or an unknown version refuses it, naming the first problem. There is no "import only the valid part". Everything is written in one D1 `batch()`.
- **Preview first**, as with the CSV: the days added and replaced, the goals and Water logs added and ignored. Nothing is written before the user confirms.
- **Any change to the shape raises the version**, an added field included, and the import keeps reading the older versions.
- **Session only.** Personal tokens authorize neither route, so agents still read only daily water totals.
- **Deleting the account offers this file instead of the CSV**, since it is the copy that holds everything being deleted.

## Consequences

- An account can be moved or restored by the user alone. Preferences, reminders, Containers and API tokens are set up again by hand.
- A Water log undone in the account after the export comes back when that file is imported.
- A new measurement, goal or Water log field has to be added to the file's contract, with a new version.
- Alternatives not taken: more CSV files, one per kind of data, which the user would have to keep together; a merge of each day's fields, which could mix two versions of a day; and closing or shortening the account's goal to fit the file's.
