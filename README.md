# RprtWrtr

A report-writing desk for one teacher: subject, form tutor and housemaster reports, drafted in your own voice from your own notes, checked before they go anywhere near a parent, and exchanged with iSAMS by file.

## What it does

- **Import from iSAMS** (CSV or Excel): class lists, past reports, this cycle's grades and colleagues' subject reports. Columns are matched automatically, previewed before saving, and the layout is remembered for next time.
- **Drop files anywhere**: drag one or several files onto any screen. Old reports in Word, PDF or text go straight into My voice (below). Class lists, grades, the school's iSAMS upload template, screenshots and backups are recognised from their content, queued, and opened in the right place. A dropped upload template becomes the exact column layout for exports.
- **Your voice from old reports, with nothing to fill in**: drop Word (`.docx`), PDF or text files of reports you have written, in any layout and as many as you like. Each report is read on the device and kept as an example of your writing; there is no review screen, no pupil matching and nothing to tick. The pupil's first name is found in each report and swapped out before anything goes into a prompt. Subject, year group and date come from the file name and the text; a file that never names its subject takes the one the others share. Dropping the same file twice adds nothing. A document holding several teachers' reports (a full report from iSAMS, say) is not your voice: only reports under your own name are kept, and otherwise it goes to the import screen to be filed against pupils. Reports can also be pasted in. Scanned PDFs and the old `.doc` format are not read.
- **What it learns**: from all your reports, the app measures sentence length, how often you open with the pupil's name, first-person use, punctuation habits, common openings and endings, the phrases you return to (for example "is working towards", "pleasure to teach") and your usual length. My voice shows what it found and lists each file, which can be opened or removed.
- **Paste a screenshot of a class list**: on the import screen, paste an image from the clipboard; the names, School IDs and genders are read on the device (no image is uploaded) and shown beside the screenshot for checking before anything is saved.
- **Pronouns**: taken from the iSAMS gender column where there is one. Otherwise assumed from the forename when it is clear-cut and marked as assumed; names used either way, or not on the app's list, are flagged for you to choose. One screen confirms or corrects them all, and anything you set is never overwritten.
- **Notes all term**: press `N` on any screen, type a name and a sentence. Notes are the evidence every draft is built from.
- **Draft the set**: builds one prompt for a whole class containing your voice profile, your measured habits and recurring phrases, six of your own reports chosen automatically (same kind and subject, near the length wanted, drawn from several files), the corrections you made to earlier drafts, and each pupil's notes, grades and previous reports. Where your reports usually run shorter than the cycle's limit, drafts keep to your usual length. You paste it into Claude and paste the reply back; the app files each report against the right pupil.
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

Reading old reports for your voice was tested on five of your own Word files (December 2023 English reports, 2nd Form to Lower Sixth): all 64 reports were read, each pupil's name was found, and none reached the prompt. PDFs, and documents with name headings or several teachers' reports, were tested only on documents made for the purpose, not on PDFs produced by iSAMS.
