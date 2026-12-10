# RprtWrtr

A report-writing desk for one teacher: subject, form tutor and housemaster reports, drafted in your own voice from your own notes, checked before they go anywhere near a parent, and exchanged with iSAMS by file.

## What it does

- **Import from iSAMS** (CSV or Excel): class lists, past reports, this cycle's grades and colleagues' subject reports. Columns are matched automatically, previewed before saving, and the layout is remembered for next time.
- **Drop files anywhere**: drag one or several files onto any screen. The app recognises class lists, past reports, grades, the school's iSAMS upload template, screenshots and its own backups from their content, queues them, and opens each in the right place. A dropped upload template becomes the exact column layout for exports.
- **Past reports in Word and PDF**: drop a `.docx` or a PDF with text in it and the app splits it into one report per pupil. It finds name headings by the shape of the page (a short line of names, then a paragraph of report), bold or not, forename or surname first, full names or first names alone. It also reads tables of names and text with no heading row, documents where each paragraph simply opens with the pupil's name, and subject, tutor and housemaster headings. `###` and `**` left over from a chat assistant are tidied away. The cycle is taken from the document or its file name (`Short_5_Dec-2324.docx` is December 2023), the subject is guessed from the text where every report mentions it, and a nickname the report uses (Sandy for Alexandra) is offered as the known-as name. Everything is shown for checking before it is saved, with the forename, surname and known-as name of each new pupil editable and doubtful matches flagged. A Word table with headings goes to the usual column matcher. Scanned PDFs and the old `.doc` format are not read.
- **Notes in Word and PDF**: a document of notes on each pupil (named `…Notes…`, or switched to notes on the review screen) is filed under Notes for the cycle it was written for, not taken as reports. When the notes behind a past report are on file, drafting prompts show the two side by side, so drafts learn how you turn notes into a report.
- **First names alone**: a document that gives only first names is matched to pupils on file only when most of its names are there (its class list, or the notes that went with it); otherwise its pupils are added as new ones, never merged with another child of the same first name.
- **Paste a screenshot of a class list**: on the import screen, paste an image from the clipboard; the names, School IDs and genders are read on the device (no image is uploaded) and shown beside the screenshot for checking before anything is saved.
- **Pronouns**: taken from the iSAMS gender column where there is one. Otherwise assumed from the forename when it is clear-cut and marked as assumed; names used either way, or not on the app's list, are flagged for you to choose. One screen confirms or corrects them all, and anything you set is never overwritten.
- **Notes all term**: press `N` on any screen, type a name and a sentence. Notes are the evidence every draft is built from.
- **Draft the set**: builds one prompt for a whole class containing your voice profile, a spread of reports you have written (with the notes they were written from where those are on file, and preferring ones free of machine-like wording), the corrections you made to earlier drafts, and each pupil's notes, grades and previous reports. You paste it into Claude and paste the reply back; the app files each report against the right pupil.
- **Pseudonymised**: pupil names, teacher names, email addresses and any words you list are replaced with placeholders before the prompt is shown, and restored on your device afterwards. The dialog warns if anything name-like slipped through.
- **Checks**: wrong name, wrong pronouns, leftover placeholders, over length, phrases repeated across the set or from the pupil's last report, wording that reads as machine-written, your own never-use list, missing target, tidiness. Red items block "Mark final".
- **History beside the draft**: previous reports, grade trend and last time's target for each pupil; for tutor and housemaster reports, this cycle's subject reports.
- **Learns from edits**: when you finalise a drafted report, what you changed is kept and fed into later prompts. Review or delete these under My voice.
- **Export to iSAMS**: a CSV or Excel file keyed on School ID with configurable headings, or a copy-one-by-one list for pasting into the iSAMS report editor.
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

The import and export were built against the usual shape of iSAMS exports, not against files from the school. Test with a real class-list export, a past-reports export and whatever template the school's iSAMS report import expects, and adjust the column headings under Export.

The Word reader has been tried on ten of the teacher's own 2023-24 files (seven report documents and three notes documents, in five different layouts): all 103 reports and 41 notes were split and named correctly, and each notes file paired with its reports whichever was imported first. Those files are not kept in this repository; the tests use made-up names in the same layouts. The PDF reader has still only been tried on documents made for the purpose, not on PDFs produced by iSAMS.
