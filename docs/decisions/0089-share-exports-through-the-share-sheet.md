---
status: Accepted
area: product
amends: ["0083"]
---

# 0089 — Share Exports Through the Share Sheet

## Status

Accepted

## Context

The CSV and the JSON file of [ADR 0083](0083-export-and-import-the-account-data-as-json.md) could only be downloaded, so keeping a copy in Google Drive from a phone took a second step outside the app. A prototype on an iPhone showed that Safari's share sheet takes both files, and that it refuses to open when the file arrives several seconds after the tap.

## Decision

- **The device's share sheet, not the Google Drive API.** An export row under each download calls `navigator.share` with the file, and Drive is one of the destinations. It needs no Google permission, token or setup, and also reaches every other app on the device.
- **The row appears only where it works.** `navigator.canShare` is asked about each file type, because a browser can take CSV and refuse JSON. The download is always there.
- **The file is fetched on the tap.** Loading it when the screen opens would read the whole account on every visit. When the browser no longer accepts the tap, a toast says the file is ready and its button shares that same file.
- **"Download" saves to the device, "Export" sends to another app.** The share sheet is the means; what the user is doing is exporting, so the app never says "Share".

## Consequences

- The app can't tell whether the file reached its destination: the share sheet reports only that it closed, so a finished share shows no message.
- Browsers without file sharing keep only the download. Sharing also needs HTTPS, so it can't be tried through `npm run dev:lan`.
- Alternative not taken: saving through the Drive API with the `drive.file` scope, which works on any browser but adds a Google consent, for the few taps it saves. It is worth revisiting for automatic backups, which the share sheet can't do.
