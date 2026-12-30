---
status: Accepted
area: product
amends: ["0064", "0071"]
amended-by: ["0089"]
---

# 0083 — Export and Import the Account's Data as JSON

## Status

Accepted

## Context

The CSV export ([ADR 0005](0005-include-csv-export-v1.md)) is a table of measurements, made for a spreadsheet. Goals and Water logs had no way out of the app, so a user who deleted the account or moved to another one lost them. A table with one row per date has no place for a goal's validity period or for several drinks a day, and the CSV import is tolerant on purpose ([ADR 0043](0043-import-csv-by-column-name-with-validated-preview.md), [ADR 0049](0049-empty-csv-cell-keeps-the-stored-value.md)), the opposite of what restoring a copy needs.

## Decision

- **One JSON file with everything the user recorded.** It has a format `version`, the export time, and the lists of measurements, goals and Daily water totals. The CSV stays as it is, for spreadsheets.
- **Stored values only, in kg, cm and ml.** Hidden fields and Water logged before Water was turned off are included; derived values such as BMI are not. Goals include the ended ones, with their start references and validity periods.
- **Water goes out as one total per date.** The app shows single logs only for today; for a past day only the total matters. Several logs a day made water almost the whole file, and most of the CPU time a request takes to validate it. The times, amounts and Container names of each drink stay out.
- **No ids.** The ids of measurements and goals are unique across accounts, so the import makes new ones. A measurement keeps its creation and update times.
- **A day in the file replaces the account's whole day**, empty fields included. The file is a full copy of the day, so an empty field means "not recorded", unlike an empty CSV cell.
- **A goal that overlaps one in the account is ignored**, so an import never changes the active goal. This also makes a second import of the same file add nothing.
- **A date that already has water in the account is ignored.** Adding the totals would double them on a second import, and replacing would delete real logs. On any other date the total becomes one Water log with no Container, at noon UTC or at the import time when that is earlier, so the table and everything that reads it stay the same.
- **The whole file or nothing.** The app writes the file, so anything it wouldn't write means damage: one invalid value, two goals that overlap, a repeated date, or an unknown version refuses it, naming the first problem. There is no "import only the valid part". Everything is written in one D1 `batch()`.
- **Preview first**, as with the CSV: the days added and replaced, the goals and days of water added and ignored. Nothing is written before the user confirms.
- **Any change to the shape raises the version**, an added field included, and the import keeps reading the older versions.
- **Session only.** Personal tokens authorize neither route, so agents still read only daily water totals.
- **Deleting the account offers this file instead of the CSV**, since it is the copy that holds everything being deleted.

## Consequences

- An account can be moved or restored by the user alone. Preferences, reminders, Containers and API tokens are set up again by hand.
- A day of water the account has only in part isn't completed by the file, and an imported day on today's list can only be deleted as a whole.
- A new measurement, goal or water field has to be added to the file's contract, with a new version.
- Alternatives not taken: single Water logs with their ids, which restore every drink at many times the size; more CSV files, one per kind of data, which the user would have to keep together; a merge of each day's fields, which could mix two versions of a day; and closing or shortening the account's goal to fit the file's.
