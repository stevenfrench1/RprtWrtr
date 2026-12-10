# RprtWrtr

A report-writing desk for one teacher: subject, form tutor and housemaster reports, drafted in your own voice from your own notes, checked before they go anywhere near a parent, and exchanged with iSAMS by file.

## What it does

- **Import from iSAMS** (CSV or Excel): class lists, past reports, this cycle's grades and colleagues' subject reports. Each file opens on one screen that says what will happen before anything is saved: how many pupils are already on file and which are new, which sets are created or joined, how many reports merge with ones already here, and anything that needs a decision. The cycle, set, report type, subject and author are filled in from the file where it says (a cycle name in the title line or file name, a set code in the file name, the set most of the pupils are in, your name in a teacher column). Past reports never go into the current cycle unless you choose it, so they cannot end up in this cycle's upload. Column matching is folded away once the columns are read, and a layout seen before is remembered, so a repeat export is one click.
- **Workbooks with a tab per set or per cycle**: tabs with the same columns are read as one file, with the tab name kept as the set or the cycle; tabs laid out differently are opened one after another.
- **Keeping sets in step**: re-importing a class list offers to take pupils who are no longer in it off the set (their reports and notes stay). Tutor and house lists can take their sets from the form or house column.
- **Round-trip status**: the import screen shows where things stand: class lists and missing School IDs, past reports, this cycle's grades, the upload template, and how many final reports are ready to send back.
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
- **Export to iSAMS**: a CSV or Excel file keyed on School ID with configurable headings, or a copy-one-by-one list for pasting into the iSAMS report editor. The screen lists only sets with reports this cycle, with how many are final, names the reports still to finish, and lets you type a missing School ID in place.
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

`npm run build` produces a static site in `dist/` that can be opened from any static host. `npm test` runs the unit tests for the pseudonymiser, checks, prompt parser, iSAMS file handling, import planning and backup encryption.

## Decisions recorded at intake (8 December 2026)

Single user; data on the device only (local-first lane, no backend); iSAMS by file export and import, not the API; AI by copy and paste through Claude with names pseudonymised first; laptop first; report types subject, form tutor and housemaster; length limits set per cycle; voice learned from past reports, a style interview and edits.

The data is children's school records, for which the school is the data controller. The Groundwork kit was not reachable from the session that built this, so no `gw.py` profile, scaffold or gate has been run yet.

## Not yet verified

The import and export were built against the usual shape of iSAMS exports, not against files from the school. Test with a real class-list export, a past-reports export and whatever template the school's iSAMS report import expects, and adjust the column headings under Export.

Workbooks with several tabs, cycle names read from file names and title lines, and set codes read from file names were tested on files made for the purpose. Check the "What will happen" lines on the first real import of each kind.

The Word and PDF reader was tested on documents made for the purpose, not on real school reports or PDFs produced by iSAMS. Expect to correct some splits on the review screen until it has been tried on real files.
