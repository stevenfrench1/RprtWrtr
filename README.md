# RprtWrtr

A report-writing desk for one teacher: subject, form tutor and housemaster reports, drafted in your own voice from your own notes, checked before they go anywhere near a parent, and exchanged with iSAMS by file.

## What it does

- **Fill in the iSAMS report template**: download the Excel template for a cycle from iSAMS and drop it anywhere in the app. Every sheet is read: the cycle, its writing window, the pupils, the comment column with its length rule (for example 300 to 600 characters) and any grade columns with their dropdown values. One review screen saves the pupils and a set for each sheet, asks once for pronouns where iSAMS gives none, and shows side by side anything in the file that differs from the app. Reports are then held to the template's own limits, grade columns become dropdowns of the values iSAMS accepts, and Export fills in the same file: only reports marked final go in, grades go in whenever chosen, and every other byte of the file, including iSAMS's hidden IDs and versions, is left as iSAMS made it. Upload that file back to iSAMS. A later download, or a copy edited in Excel, can be dropped in at any time; the newest download is kept as the file to fill.
- **Import from iSAMS** (CSV or Excel): class lists, past reports, this cycle's grades and colleagues' subject reports. Columns are matched automatically, previewed before saving, and the layout is remembered for next time.
- **Drop files anywhere**: drag one or several files onto any screen. The app recognises class lists, past reports, grades, the school's iSAMS upload template, screenshots and its own backups from their content, queues them, and opens each in the right place. A dropped upload template becomes the exact column layout for exports.
- **Past reports in Word and PDF**: drop a `.docx` or a PDF with text in it and the app splits it into one report per pupil, using name headings, subject, tutor and housemaster headings, grade lines and, failing those, the name each paragraph mentions. Everything is shown for checking before it is saved, with doubtful matches flagged. A Word table with headings goes to the usual column matcher. Scanned PDFs and the old `.doc` format are not read.
- **Paste a screenshot of a class list**: on the import screen, paste an image from the clipboard; the names, School IDs and genders are read on the device (no image is uploaded) and shown beside the screenshot for checking before anything is saved.
- **Pronouns**: taken from the iSAMS gender column where there is one. Otherwise assumed from the forename when it is clear-cut and marked as assumed; names used either way, or not on the app's list, are flagged for you to choose. One screen confirms or corrects them all, and anything you set is never overwritten.
- **Notes all term**: press `N` on any screen, type a name and a sentence. Notes are the evidence every draft is built from.
- **Draft the set**: builds one prompt for a whole class containing your voice profile, a spread of reports you have written, the corrections you made to earlier drafts, and each pupil's notes, grades and previous reports. You paste it into Claude and paste the reply back; the app files each report against the right pupil.
- **Pseudonymised**: pupil names, teacher names, email addresses and any words you list are replaced with placeholders before the prompt is shown, and restored on your device afterwards. The dialog warns if anything name-like slipped through.
- **Checks**: wrong name, wrong pronouns, leftover placeholders, over length, phrases repeated across the set or from the pupil's last report, wording that reads as machine-written, your own never-use list, missing target, tidiness. Red items block "Mark final".
- **History beside the draft**: previous reports, grade trend and last time's target for each pupil; for tutor and housemaster reports, this cycle's subject reports.
- **Learns from edits**: when you finalise a drafted report, what you changed is kept and fed into later prompts. Review or delete these under My voice.
- **Export to iSAMS**: the filled iSAMS template (above), a CSV or Excel file keyed on School ID with configurable headings, or a copy-one-by-one list for pasting into the iSAMS report editor.
- **Limit templates**: named sets of length limits (for example interim or end of year) that you apply when starting a cycle, so each round matches what iSAMS enforces.
- **Encrypted backup** to a single passphrase-protected file, and restore.

## Where the data lives

Everything is stored in the browser's own database (IndexedDB) on the device. There is no server and no account. The built app carries a Content Security Policy of `connect-src 'self'`, so the browser refuses any connection except to the app's own address, which it uses only to load its own files (including the text recognition engine for screenshots). Clearing browser data removes the work; make backups.

## Running it

```bash
npm install
```

```bash
npm run dev
```

`npm run build` produces a static site in `dist/` that can be opened from any static host. `npm test` runs the unit tests for the pseudonymiser, checks, prompt parser, iSAMS file handling and backup encryption.

## Decisions recorded at intake (8 December 2026)

Single user; data on the device only (local-first lane, no backend); iSAMS by file export and import, not the API; AI by copy and paste through Claude with names pseudonymised first; laptop first; report types subject, form tutor and housemaster; length limits set per cycle; voice learned from past reports, a style interview and edits.

The data is children's school records, for which the school is the data controller. The Groundwork kit was not reachable from the session that built this, so no `gw.py` profile, scaffold or gate has been run yet.

## Not yet verified

The filled iSAMS template has been checked against a real template downloaded from iSAMS (a housemaster comment sheet): the filled file differs from the download only in the comment cells and the shared-string table, and opens in Excel-compatible readers. Uploading it back to iSAMS has not yet been tried; do one upload with a single report first. The app never changes iSAMS's hidden columns (`tblReportStoreID`, `intVersion`, `Progress`), so iSAMS sees the versions it handed out. Templates with grade columns were tested on made-up files in the same layout, not on a real subject template.

The import and export were built against the usual shape of iSAMS exports, not against files from the school. Test with a real class-list export, a past-reports export and whatever template the school's iSAMS report import expects, and adjust the column headings under Export.

The Word and PDF reader was tested on documents made for the purpose, not on real school reports or PDFs produced by iSAMS. Expect to correct some splits on the review screen until it has been tried on real files.
