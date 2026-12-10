import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import type { IsamsTemplate, Pupil, Report } from '../types';
import { dumpJson, parseDump } from './backup';
import { runChecks } from './checks';
import {
  downloadFilled,
  filledName,
  findConflicts,
  heldInIsams,
  inheritedState,
  missedUpload,
  planExport,
  repeatedNote,
  repeatedRows,
  TRACKED_SINCE,
  templateKey,
  uploadState,
} from './templates';
import { fillTemplate, readTemplate } from './xlsxTemplate';

// A workbook laid out the way iSAMS lays out its report template, with fictional pupils.
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
function fakeTemplate(opts: { grades?: boolean; twice?: boolean } = {}) {
  const strings: string[] = [];
  const s = (t: string) => {
    const i = strings.indexOf(t);
    return i >= 0 ? i : strings.push(t) - 1;
  };
  const str = (ref: string, t: string, style = '') => `<c r="${ref}"${style} t="s"><v>${s(t)}</v></c>`;
  const num = (ref: string, n: number) => `<c r="${ref}"><v>${n}</v></c>`;
  const info = [
    `<row r="1">${str('A1', 'Report Template for Alex Example')}</row>`,
    `<row r="3">${str('A3', 'Date of Download')}<c r="B3" s="1"><v>46366.25</v></c></row>`,
    `<row r="5">${str('A5', 'Report Cycle')}${str('B5', 'Grade Sheet 2026 Autumn2 3F')}</row>`,
    `<row r="6">${str('A6', 'Report Cycle ID')}${num('B6', 978)}</row>`,
    `<row r="8">${str('A8', 'Start Date')}<c r="B8" s="1"><v>46346</v></c></row>`,
    `<row r="9">${str('A9', 'End Date')}<c r="B9" s="1"><v>46367</v></c></row>`,
    `<row r="10">${str('A10', 'Printing Date')}<c r="B10" s="1"><v>46371</v></c></row>`,
    `<row r="12">${str('A12', 'Report Type')}${num('B12', 9)}</row>`,
    `<row r="13">${str('A13', 'Staff UserCode')}${str('B13', 'AE0001')}</row>`,
    `<row r="14">${str('A14', 'Unique Stamp')}${str('B14', '00000000-1111-2222-3333-444444444444')}</row>`,
    `<row r="16">${str('A16', 'Worksheets')}</row>`,
    `<row r="17">${str('A17', '1  Oakhurst T509')}</row>`,
  ].join('');
  const g = opts.grades;
  const pupilsRows = [
    ['P0001', '900001', '1', 'Ashdown', 'Toby', '3', ''],
    ['P0002', '', '', 'Brierley', 'Felix', '', ''],
    ['P0003', '', '', 'Castell', 'Hugo', '', 'Hugo has had a settled term.'],
    // iSAMS made Toby a second report: the file then has a row for each.
    ...(opts.twice ? [['P0001', '900002', '1', 'Ashdown', 'Toby', '3', '']] : []),
  ]
    .map((p, i) => {
      const r = 7 + i;
      const comment = p[6] ? str(`H${r}`, p[6], ' s="6"') : i === 0 ? str(`H${r}`, '', ' s="6"') : `<c r="H${r}" s="6" />`;
      return `<row r="${r}" spans="1:${g ? 10 : 8}" ht="70" customHeight="1">${str(`A${r}`, p[0])}${p[1] ? str(`B${r}`, p[1]) : ''}${p[2] ? str(`C${r}`, p[2]) : ''}${str(`D${r}`, p[3])}${str(`E${r}`, p[4])}${str(`F${r}`, 'Oakhurst')}${p[5] ? str(`G${r}`, p[5]) : ''}${comment}${g ? `<c r="I${r}" s="6" />` : ''}</row>`;
    })
    .join('');
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet ${NS}><dimension ref="A1:${g ? 'J' : 'H'}9" /><sheetData>` +
    `<row r="1" hidden="1">${str('A1', 'Oakhurst')}${str('B1', 'Oakhurst')}${num('C1', 45)}${num('H1', 509)}</row>` +
    `<row r="2" hidden="1">${str('H2', 'Comment')}</row>` +
    `<row r="5">${str('A5', 'Pupil Details', ' s="3"')}${str('H5', 'Comment', ' s="3"')}</row>` +
    `<row r="6">${['SchoolID', 'tblReportStoreID', 'intVersion', 'Surname', 'Forename', 'House', 'Progress'].map((h, i) => str(`${'ABCDEFG'[i]}6`, h, ' s="4"')).join('')}${str('H6', 'House Staff Comment')}${g ? str('I6', 'Effort') + str('J6', 'Attainment') : ''}</row>` +
    pupilsRows +
    `</sheetData><sheetProtection password="89F9" sheet="1" /><mergeCells count="1"><mergeCell ref="A5:G5" /></mergeCells>` +
    `<dataValidations count="${g ? 3 : 1}"><dataValidation type="textLength" showErrorMessage="1" promptTitle="Required Field" prompt="This is a required field with a minimum length of 300 and a maximum length of 600." sqref="H7:H9"><formula1>300</formula1><formula2>600</formula2></dataValidation>` +
    (g ? `<dataValidation type="list" sqref="I7 I8 I9"><formula1>"A,B,C,D"</formula1></dataValidation><dataValidation type="list" sqref="J7:J9"><formula1>'iSAMS Information'!$A$1:$A$3</formula1></dataValidation>` : '') +
    `</dataValidations><customProperties><customPr name="Fullname" r:id="rId1" /></customProperties></worksheet>`;
  const lists = g ? `<row r="1">${str('A1', '1')}</row><row r="2">${str('A2', '2')}</row><row r="3">${str('A3', '3')}</row>` : '';
  const ws = (rows: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet ${NS}><sheetData>${rows}</sheetData></worksheet>`;
  const infoXml = ws(info);
  const listXml = ws(lists);
  const ct = (part: string, type: string) => `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${type}+xml" />`;
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" /><Default Extension="xml" ContentType="application/xml" />${ct('xl/workbook.xml', 'sheet.main')}${[1, 2, 3].map((n) => ct(`xl/worksheets/sheet${n}.xml`, 'worksheet')).join('')}${ct('xl/sharedStrings.xml', 'sharedStrings')}</Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml" /></Relationships>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0"?><workbook ${NS}><workbookPr /><sheets><sheet name="Information" sheetId="1" r:id="rId2" /><sheet name="1  Oakhurst T509" sheetId="3" r:id="rId3" /><sheet name="iSAMS Information" sheetId="2" r:id="rId4" /></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml" /><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml" /><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml" /><Relationship Id="rId7" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml" /></Relationships>`),
    'xl/worksheets/sheet1.xml': strToU8(infoXml),
    'xl/worksheets/sheet2.xml': strToU8(sheet),
    'xl/worksheets/_rels/sheet2.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customProperty" Target="../customProperty1.bin" /></Relationships>`),
    'xl/customProperty1.bin': new Uint8Array([49, 0, 32, 0, 32, 0, 79, 0]),
    'xl/worksheets/sheet3.xml': strToU8(listXml),
  };
  const refs = [infoXml, sheet, listXml].reduce((n, x) => n + (x.match(/t="s"/g)?.length ?? 0), 0);
  files['xl/sharedStrings.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst ${NS.split(' ')[0]} count="${refs}" uniqueCount="${strings.length}">${strings.map((t) => (t ? `<si><t>${t}</t></si>` : '<si><t /></si>')).join('')}</sst>`,
  );
  return zipSync(files);
}

const SHEET = 'xl/worksheets/sheet2.xml';
const text = (n: number, start = 'Toby') => `${start} ${'has worked steadily and well this term. '.repeat(20)}`.slice(0, n).trimEnd() + '.';

describe('iSAMS report template', () => {
  it('reads the cycle, the sheet, the comment rule and the pupils', () => {
    const t = readTemplate(fakeTemplate())!;
    expect(t.info).toMatchObject({
      teacher: 'Alex Example', cycleName: 'Grade Sheet 2026 Autumn2 3F', cycleId: '978', start: '2026-11-20', end: '2026-12-11',
      printing: '2026-12-15', downloaded: '2026-12-10T06:00', reportType: '9', staffCode: 'AE0001',
    });
    expect(t.sheets).toHaveLength(1);
    const s = t.sheets[0];
    expect(s).toMatchObject({ name: '1  Oakhurst T509', path: SHEET, group: 'Oakhurst', kind: 'house' });
    expect(s.fields).toHaveLength(1);
    expect(s.fields[0]).toMatchObject({ col: 'H', title: 'House Staff Comment', role: 'comment', min: 300, max: 600, required: true });
    expect(s.rows.map((r) => [r.row, r.isamsId, r.forename, r.surname, r.house])).toEqual([
      [7, 'P0001', 'Toby', 'Ashdown', 'Oakhurst'],
      [8, 'P0002', 'Felix', 'Brierley', 'Oakhurst'],
      [9, 'P0003', 'Hugo', 'Castell', 'Oakhurst'],
    ]);
    expect(s.rows[2].values.H).toBe('Hugo has had a settled term.');
  });

  it('reads the report ID and version iSAMS put on each row, and how many reports it already held', () => {
    const s = readTemplate(fakeTemplate())!.sheets[0];
    expect(s.rows.map((r) => [r.store, r.version])).toEqual([['900001', '1'], ['', ''], ['', '']]);
    // They are iSAMS's bookkeeping, never fields to fill.
    expect(s.fields.map((f) => f.col)).toEqual(['H']);
    // Toby's report exists in iSAMS but has no comment yet.
    expect(heldInIsams({ sheets: [s] })).toEqual({ held: 1, rows: 3, empty: 1 });
    // A template saved before the app read them says nothing either way.
    const old = { ...s, rows: s.rows.map(({ store: _s, version: _v, ...r }) => r) };
    expect(heldInIsams({ sheets: [old] })).toBeNull();
  });

  it('reads grade columns with their dropdown values, inline or from another sheet', () => {
    const s = readTemplate(fakeTemplate({ grades: true }))!.sheets[0];
    expect(s.fields.map((f) => [f.col, f.role, f.options.join('')])).toEqual([['H', 'comment', ''], ['I', 'grade', 'ABCD'], ['J', 'grade', '123']]);
  });

  it('leaves ordinary spreadsheets alone', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['School ID', 'Forename', 'Surname', 'Comment'], ['1', 'A', 'B', '']]), 'Reports');
    expect(readTemplate(new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })))).toBeNull();
    expect(readTemplate(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it('fills only the comment and grade cells and passes everything else through untouched', () => {
    const src = fakeTemplate({ grades: true });
    const out = fillTemplate(src, [{ path: SHEET, cells: [
      { ref: 'H7', value: 'Toby & co. <b>\r\nSecond line' },
      { ref: 'H8', value: 'Felix' },
      { ref: 'I8', value: 'B' },
      { ref: 'J9', value: '2', numeric: true },
      { ref: 'K9', value: 'beyond the last cell' },
      { ref: 'H12', value: 'a row that was not there' },
    ] }]);
    const a = unzipSync(src);
    const b = unzipSync(out);
    expect(Object.keys(b)).toEqual(Object.keys(a));
    for (const k of Object.keys(a)) if (k !== SHEET && k !== 'xl/sharedStrings.xml') expect(b[k]).toEqual(a[k]);

    const x = strFromU8(b[SHEET]);
    expect(x).toContain('<sheetProtection password="89F9" sheet="1" />');
    expect(x).toContain('<customPr name="Fullname" r:id="rId1" />');
    expect(x).toMatch(/<c r="H8" s="6" t="s"><v>\d+<\/v><\/c>/); // style kept on a cell that was self-closing
    expect(x).toContain('<c r="J9"><v>2</v></c>'); // numbers stay numbers
    expect(x).toMatch(/<c r="I9" s="6" \/><c r="J9"><v>2<\/v><\/c><c r="K9" t="s">/); // new cells in column order

    const back = readTemplate(out)!.sheets[0];
    expect(back.rows[0].values.H).toBe('Toby & co. <b>\nSecond line');
    expect(back.rows[1].values).toMatchObject({ H: 'Felix', I: 'B' });
    expect(back.rows[2].values).toMatchObject({ H: 'Hugo has had a settled term.', J: '2' });

    // Another reader agrees, and the shared string totals add up.
    const wb = XLSX.read(out);
    expect(wb.Sheets['1  Oakhurst T509'].H7.v).toBe('Toby & co. <b>\nSecond line');
    expect(wb.Sheets['1  Oakhurst T509'].H12.v).toBe('a row that was not there');
    const sst = strFromU8(b['xl/sharedStrings.xml']);
    const unique = sst.match(/<si>/g)!.length;
    const refs = [SHEET, 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet3.xml'].reduce((n, p) => n + (strFromU8(b[p]).match(/t="s"/g)?.length ?? 0), 0);
    expect(sst).toContain(`count="${refs}" uniqueCount="${unique}"`);
  });

  it('plans the upload: final reports within the rule go in, nothing else does', () => {
    const parsed = readTemplate(fakeTemplate({ grades: true }))!;
    const pupils = new Map<string, Pupil>(
      parsed.sheets[0].rows.map((r, i) => [`p${i}`, { id: `p${i}`, isamsId: r.isamsId, forename: r.forename, preferred: '', surname: r.surname, gender: 'm', year: '', form: '', house: '' }]),
    );
    const t: IsamsTemplate = {
      id: 't', key: templateKey(parsed.info), fileName: 'report-4.xlsx', bytes: new ArrayBuffer(0), info: parsed.info, cycleId: 'c', loadedAt: 0,
      sheets: parsed.sheets.map((s) => ({ ...s, groupId: 'g', rows: s.rows.map((r, i) => ({ ...r, pupilId: `p${i}` })) })),
    };
    const rep = (i: number, patch: Partial<Report>): Report => ({
      id: `r${i}`, cycleId: 'c', pupilId: `p${i}`, groupId: 'g', kind: 'house', subject: '', author: '', mine: true, grades: {},
      text: '', aiDraft: '', query: '', status: 'todo', copied: false, updatedAt: 0, ...patch,
    });
    const reports = [
      rep(0, { text: text(420), status: 'final', grades: { Effort: 'b', Attainment: '3' } }),
      rep(1, { text: text(420, 'Felix'), status: 'draft', grades: { Effort: 'E' } }),
      rep(2, { text: text(250, 'Hugo'), status: 'final' }),
    ];
    const plan = planExport(t, reports, pupils);
    const s = plan.sheets[0];
    expect(s.cells.map((c) => c.ref)).toEqual(['H7', 'I7', 'J7']);
    expect(s.cells[1].value).toBe('B'); // spelt as the dropdown spells it
    expect(s.ready).toBe(1);
    expect(s.waiting.map((w) => `${w.who}: ${w.what}`)).toEqual(['Felix Brierley: comment in draft', 'Felix Brierley: no Attainment', 'Hugo Castell: no Effort', 'Hugo Castell: no Attainment']);
    expect(s.problems.map((w) => w.who)).toEqual(['Felix Brierley', 'Hugo Castell']);
    expect(s.problems[1].what).toMatch(/needs at least 300/);
    expect(plan.changed).toBe(0);
    expect(plan.changedWho).toEqual([]);
    const sent = { ...t, sent: { at: 1, cells: { [`${SHEET}!H7`]: 'older text', [`${SHEET}!I7`]: 'B' } } };
    expect(planExport(sent, reports, pupils).changed).toBe(2);
    expect(planExport(sent, reports, pupils).changedWho).toEqual(['Toby Ashdown']);
    // A report that has become ready since the last download counts as changed too.
    reports[2] = { ...reports[2], text: text(420, 'Hugo'), grades: { Effort: 'A', Attainment: '1' } };
    const again = { ...t, sent: { at: 1, cells: Object.fromEntries(plan.fills.flatMap((f) => f.cells.map((c) => [`${f.path}!${c.ref}`, c.value]))) } };
    expect(planExport(again, reports, pupils).changedWho).toEqual(['Hugo Castell']);
    expect(repeatedRows(t)).toEqual([]);
    expect(filledName('report-4.xlsx')).toBe('report-4 (filled).xlsx');
    expect(filledName('report-4 (filled).xlsx')).toBe('report-4 (filled).xlsx');
    expect(filledName('Grade_Sheet_2026_Autumn2_5F_filled.xlsx')).toBe('Grade_Sheet_2026_Autumn2_5F (filled).xlsx');
  });

  describe('one download, one upload', () => {
    const parsed = readTemplate(fakeTemplate())!;
    const base: IsamsTemplate = {
      id: 't', key: templateKey(parsed.info), fileName: 'report-5.xlsx', bytes: fakeTemplate().buffer as ArrayBuffer, info: parsed.info, cycleId: 'c',
      loadedAt: Date.parse('2026-12-10T05:45Z'), tracked: true,
      sheets: parsed.sheets.map((s) => ({ ...s, groupId: 'g', rows: s.rows.map((r, i) => ({ ...r, pupilId: `p${i}` })) })),
    };
    const filledAt = Date.parse('2026-12-10T07:00Z');
    // The first upload took Toby (row 7) and Felix (row 8).
    const spent: IsamsTemplate = { ...base, sent: { at: filledAt, cells: { [`${SHEET}!H7`]: text(420), [`${SHEET}!H8`]: text(420, 'Felix') } } };
    const legacy: IsamsTemplate = { ...base, tracked: undefined };
    // iSAMS writes the download time in school time, which the teacher's browser reads as its own local time.
    const local = (utc: string) => {
      const d = new Date(utc);
      const p = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
    };
    const download = (stamp: string, utc: string) => ({ ...parsed.info, stamp, downloaded: utc && local(utc) });

    it('fills a download once, and not one saved before the app kept a record', () => {
      expect(uploadState(base)).toBe('ready');
      expect(uploadState(spent)).toBe('spent');
      expect(uploadState(legacy)).toBe('unknown');
      expect(uploadState({ ...legacy, sent: spent.sent })).toBe('spent');
    });

    it('never fills a used download again, or one that may have been used', async () => {
      const pupils = new Map<string, Pupil>([['p0', { id: 'p0', isamsId: 'P0001', forename: 'Toby', preferred: '', surname: 'Ashdown', gender: 'm', year: '', form: '', house: '' }]]);
      const report: Report = {
        id: 'r0', cycleId: 'c', pupilId: 'p0', groupId: 'g', kind: 'house', subject: '', author: '', mine: true, grades: {},
        text: text(420), aiDraft: '', query: '', status: 'final', copied: false, updatedAt: 0,
      };
      for (const t of [spent, legacy]) await expect(downloadFilled(t, planExport(t, [report], pupils))).rejects.toThrow(/download the template from iSAMS again/i);
    });

    it('keeps a dropped download used up when it is the same one, or older than the filled copy', () => {
      expect(inheritedState(undefined, parsed.info)).toEqual({ tracked: true });
      // The same download dropped again: as used as the copy already saved.
      expect(uploadState(inheritedState(spent, parsed.info))).toBe('spent');
      expect(uploadState(inheritedState(legacy, parsed.info))).toBe('unknown');
      expect(uploadState(inheritedState(base, parsed.info))).toBe('ready');
      // Another download, made before the filled copy went out: out of date once that is uploaded.
      expect(inheritedState(spent, download('another', '2026-12-10T06:30Z'))).toEqual({ sent: spent.sent, tracked: true });
      expect(uploadState(inheritedState(spent, download('another', '')))).toBe('spent');
      // One made after it carries iSAMS's new versions.
      expect(inheritedState(spent, download('another', '2026-12-10T07:05Z'))).toEqual({ tracked: true });
      // Over a copy saved before the app kept a record, only a download made since then is known to be fresh.
      expect(uploadState(inheritedState(legacy, download('another', '2026-12-10T05:39Z')))).toBe('unknown');
      expect(uploadState(inheritedState(legacy, download('another', '2026-12-11T09:00Z')))).toBe('ready');
      expect(Date.parse('2026-12-11T09:00Z')).toBeGreaterThan(TRACKED_SINCE);
      // As on 10 December: a download iSAMS made at 08:22, after this version went live, is fresh over a copy saved
      // before it; but after a filled copy went out at 08:24 it is not, since that upload came after it was made.
      expect(uploadState(inheritedState(legacy, download('report-9', '2026-12-10T08:22Z')))).toBe('ready');
      const at0824 = { ...base, sent: { at: Date.parse('2026-12-10T08:24Z'), cells: spent.sent!.cells } };
      expect(uploadState(inheritedState(at0824, download('report-9', '2026-12-10T08:22Z')))).toBe('spent');
      expect(uploadState(inheritedState(at0824, download('report-10', '2026-12-10T08:40Z')))).toBe('ready');
    });

    it('notices a newer download that shows no report for a pupil already sent', () => {
      // Toby had a report ID in the download already; Felix has none, though his report went in the filled file.
      expect(missedUpload(spent, parsed)).toEqual(['Felix Brierley']);
      const after = { sheets: parsed.sheets.map((s) => ({ ...s, rows: s.rows.map((r) => ({ ...r, store: r.store || `9100${r.row}`, version: r.version || '1' })) })) };
      expect(missedUpload(spent, after)).toEqual([]);
      expect(missedUpload(base, parsed)).toEqual([]);
    });

    it('names the later report as the spare, for each pupil', () => {
      const note = repeatedNote([{ who: 'Toby Ashdown', stores: ['519571', '519525'] }, { who: 'Hugo Castell', stores: ['99', '100'] }]);
      expect(note).toContain('Toby Ashdown (519525 and 519571) and Hugo Castell (99 and 100)');
      expect(note).toContain('delete the later ones, 519571 (Toby Ashdown) and 100 (Hugo Castell)');
      expect(repeatedNote([{ who: 'Toby Ashdown', stores: [] }])).toMatch(/delete the spare one\.$/);
    });
  });

  it('fills every row of a pupil iSAMS holds two reports for, and says so', () => {
    const bytes = fakeTemplate({ twice: true });
    const parsed = readTemplate(bytes)!;
    const rows = parsed.sheets[0].rows;
    expect(rows.map((r) => r.row)).toEqual([7, 8, 9, 10]);
    const ids = ['p0', 'p1', 'p2', 'p0'];
    const pupils = new Map<string, Pupil>(
      rows.slice(0, 3).map((r, i) => [`p${i}`, { id: `p${i}`, isamsId: r.isamsId, forename: r.forename, preferred: '', surname: r.surname, gender: 'm', year: '', form: '', house: '' }]),
    );
    const t: IsamsTemplate = {
      id: 't', key: templateKey(parsed.info), fileName: 'report-8.xlsx', bytes: new ArrayBuffer(0), info: parsed.info, cycleId: 'c', loadedAt: 0,
      sheets: parsed.sheets.map((s) => ({ ...s, groupId: 'g', rows: s.rows.map((r, i) => ({ ...r, pupilId: ids[i] })) })),
    };
    const toby: Report = {
      id: 'r0', cycleId: 'c', pupilId: 'p0', groupId: 'g', kind: 'house', subject: '', author: '', mine: true, grades: {},
      text: text(420), aiDraft: '', query: '', status: 'final', copied: false, updatedAt: 0,
    };
    const plan = planExport(t, [toby], pupils);
    expect(plan.sheets[0].cells.map((c) => `${c.ref} ${c.who}`)).toEqual(['H7 Toby Ashdown', 'H10 Toby Ashdown']);
    expect(repeatedRows(t)).toEqual([{ who: 'Toby Ashdown', stores: ['900001', '900002'] }]);
    expect(repeatedNote(repeatedRows(t))).toBe(
      'iSAMS holds more than one report for Toby Ashdown (900001 and 900002). The export gives every row the same comment, so upload the filled file first; ' +
        'then ask your iSAMS administrator to delete the later one, 900002. iSAMS treats the earliest as the pupil’s report, which is why opening a later one shows “Report Identification Mismatch”.',
    );
    const out = readTemplate(fillTemplate(bytes, plan.fills))!;
    expect(out.sheets[0].rows.map((r) => r.values.H)).toEqual([text(420), '', 'Hugo has had a settled term.', text(420)]);
  });

  it('asks only where the file and the app both have something different', () => {
    const parsed = readTemplate(fakeTemplate())!;
    const pupils: Pupil[] = parsed.sheets[0].rows.map((r, i) => ({ id: `p${i}`, isamsId: r.isamsId, forename: r.forename, preferred: '', surname: r.surname, gender: 'm', year: '', form: '', house: '' }));
    const base = { cycleId: 'c', groupId: 'g', kind: 'house' as const, subject: '', author: '', mine: true, grades: {}, aiDraft: '', query: '', status: 'draft' as const, copied: false, updatedAt: 0 };
    const reports: Report[] = [
      { ...base, id: 'a', pupilId: 'p0', text: 'Something in the app.' }, // file blank: no question
      { ...base, id: 'b', pupilId: 'p2', text: 'Hugo has had a  settled term.' }, // same but for spacing: no question
    ];
    const choice = [{ groupId: 'g', name: 'Oakhurst', kind: 'house' as const, subject: '' }];
    expect(findConflicts(parsed, choice, 'c', pupils, reports)).toHaveLength(0);
    reports[1].text = 'Hugo has had a difficult term.';
    const c = findConflicts(parsed, choice, 'c', pupils, reports);
    expect(c.map((x) => [x.who, x.app, x.file])).toEqual([['Hugo Castell', 'Hugo has had a difficult term.', 'Hugo has had a settled term.']]);
    expect(findConflicts(parsed, [{ ...choice[0], groupId: '' }], 'c', pupils, reports)).toHaveLength(0);
  });

  it('blocks a report under 90% of the template maximum as well as over it', () => {
    const pupil: Pupil = { id: 'p', isamsId: '', forename: 'Toby', preferred: '', surname: 'Ashdown', gender: 'm', genderSrc: 'file', year: '', form: '', house: '' };
    const ctx = { pupil, roster: [pupil], kind: 'house' as const, others: [], limit: { unit: 'chars' as const, min: 300, max: 600, hard: 600, hardMin: true } };
    expect(runChecks(text(250), ctx).find((i) => i.id === 'length')?.level).toBe('error');
    expect(runChecks(text(420), ctx).find((i) => i.id === 'length')?.msg).toMatch(/at least 540 of 600/);
    expect(runChecks(text(560), ctx).find((i) => i.id === 'length')).toBeUndefined();
    expect(runChecks(text(650), ctx).find((i) => i.id === 'length')?.msg).toMatch(/Over/);
    // Within 10% of the hard limit is the rule whether or not iSAMS enforces a minimum.
    const soft = { ...ctx, limit: { ...ctx.limit, hardMin: false } };
    expect(runChecks(text(250), soft).find((i) => i.id === 'length')?.level).toBe('error');
  });

  it('carries the stored file through a backup', () => {
    const bytes = fakeTemplate();
    const back = parseDump(dumpJson({ templates: [{ id: 't', bytes: bytes.buffer }] }));
    expect(new Uint8Array((back.templates[0] as { bytes: ArrayBuffer }).bytes)).toEqual(bytes);
  });
});

