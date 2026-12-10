import Papa from 'papaparse';
import { knownAs, type ExportCfg, type Gender, type Group, type Pupil, type Report } from '../types';

export type Target =
  | 'ignore'
  | 'isamsId'
  | 'forename'
  | 'preferred'
  | 'surname'
  | 'fullName'
  | 'gender'
  | 'year'
  | 'form'
  | 'house'
  | 'set'
  | 'subject'
  | 'cycle'
  | 'author'
  | 'comment'
  | 'grade';

export const TARGET_LABEL: Record<Target, string> = {
  ignore: 'Do not import',
  isamsId: 'School ID',
  forename: 'Forename',
  preferred: 'Preferred name',
  surname: 'Surname',
  fullName: 'Full name (one column)',
  gender: 'Gender',
  year: 'Year group',
  form: 'Form / tutor group',
  house: 'House',
  set: 'Set / class code',
  subject: 'Subject',
  cycle: 'Report cycle',
  author: 'Teacher',
  comment: 'Report comment',
  grade: 'Grade (keeps this heading)',
};

const SYN: [Target, string[]][] = [
  ['isamsId', ['schoolid', 'pupilid', 'txtschoolid', 'id', 'studentid', 'isamsid', 'schoolcode', 'txtschoolcode', 'pupilcode']],
  ['forename', ['forename', 'firstname', 'txtforename', 'givenname', 'pupilforename']],
  ['preferred', ['preferredname', 'preferredforename', 'knownas', 'txtpreferredname', 'preferred', 'pupilpreferredname']],
  ['surname', ['surname', 'lastname', 'txtsurname', 'familyname', 'pupilsurname']],
  ['fullName', ['name', 'pupilname', 'pupil', 'fullname', 'student', 'studentname', 'txtfullname', 'txtname']],
  ['gender', ['gender', 'sex', 'txtgender']],
  ['year', ['year', 'ncyear', 'yeargroup', 'intncyear', 'yr', 'nationalcurriculumyear']],
  ['form', ['form', 'tutorgroup', 'txtform', 'formgroup', 'registrationgroup']],
  ['house', ['house', 'boardinghouse', 'txtboardinghouse', 'academichouse', 'txtacademichouse']],
  ['set', ['set', 'setcode', 'class', 'teachingset', 'txtsetcode', 'group', 'classcode', 'teachinggroup', 'setname']],
  ['subject', ['subject', 'subjectname', 'txtsubjectname', 'course', 'txtsubject']],
  ['cycle', ['cycle', 'reportcycle', 'reportname', 'term', 'reportcyclename', 'txtreportcyclename', 'reportingcycle']],
  ['author', ['teacher', 'author', 'staff', 'teachername', 'staffname', 'reportauthor', 'initials', 'txtteacher', 'writtenby']],
  ['comment', ['comment', 'report', 'reporttext', 'txtcomment', 'teachercomment', 'text', 'comments', 'reportcomment', 'subjectcomment']],
];

const squash = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');

export function autoMap(headers: string[]): Record<string, Target> {
  const out: Record<string, Target> = {};
  const used = new Set<Target>();
  for (const h of headers) {
    const s = squash(h);
    const hit = SYN.find(([t, names]) => !used.has(t) && names.includes(s));
    if (hit) {
      out[h] = hit[0];
      used.add(hit[0]);
    } else if (/grade|effort|attain|mark|score|atl|target|predict|exam|percent|%|level|rank/i.test(h)) out[h] = 'grade';
    else out[h] = 'ignore';
  }
  return out;
}

export type FileKind = 'reports' | 'grades' | 'roster' | 'template' | 'unknown';

/** Work out what a spreadsheet is from its columns and whether they hold anything. */
export function classify(sheet: Sheet, mapping: Record<string, Target>): { kind: FileKind; why: string } {
  const col = (t: Target) => sheet.headers.map((h, i) => (mapping[h] === t ? i : -1)).filter((i) => i >= 0);
  const filled = (t: Target) => sheet.rows.filter((r) => col(t).some((i) => (r[i] ?? '').trim())).length;
  const has = (t: Target) => col(t).length > 0;
  const who = has('isamsId') || has('fullName') || has('forename') || has('surname');
  const comments = filled('comment');
  const grades = filled('grade');
  const n = sheet.rows.length;
  if (has('comment') && comments > 0)
    return { kind: 'reports', why: `report text in ${comments} of ${n} rows${has('cycle') ? ', with a cycle column' : ''}` };
  if (has('comment') && who)
    return grades > 0
      ? { kind: 'grades', why: `grades in ${grades} rows and an empty comment column` }
      : { kind: 'template', why: n ? `${n} rows with an empty comment column` : 'column headings with no rows' };
  if (!n && (who || has('comment'))) return { kind: 'template', why: 'column headings with no rows' };
  if (who && grades > 0) return { kind: 'grades', why: `grades in ${grades} rows` };
  if (who) return { kind: 'roster', why: `${n} pupils${has('set') ? ' with a set column' : ''} and no report text` };
  return { kind: 'unknown', why: 'no pupil name or School ID column could be found' };
}

export const signature = (headers: string[]) => headers.map(squash).join('|');

export interface Sheet {
  name: string;
  headers: string[];
  rows: string[][];
  /** Any title lines above the column headings, such as "Lent 2026 Reports: 9H2". */
  title?: string;
  /** The workbook tab this came from, when the file had more than one. */
  tab?: string;
}

function tidy(matrix: unknown[][], name: string): Sheet {
  const rows = matrix
    .map((r) => r.map((c) => (c == null ? '' : String(c).trim())))
    .filter((r) => r.some((c) => c));
  // iSAMS exports sometimes carry a title line; the header is the first row with 2+ filled cells.
  const start = Math.max(0, rows.findIndex((r) => r.filter(Boolean).length >= 2));
  const headers = (rows[start] ?? []).map((h, i) => h || `Column ${i + 1}`);
  const title = rows.slice(0, start).map((r) => r.filter(Boolean).join(' ')).join(' · ');
  return { name, headers, rows: rows.slice(start + 1), ...(title ? { title } : {}) };
}

export function parseText(text: string, name = 'Pasted data'): Sheet {
  const res = Papa.parse<string[]>(text.replace(/^\ufeff/, ''), { skipEmptyLines: true });
  return tidy(res.data, name);
}

/** Read a CSV or Excel file. A workbook can give several sheets, one per tab that needs importing on its own. */
export async function readSheets(file: File): Promise<Sheet[]> {
  if (/\.(xlsx|xlsm|xls)$/i.test(file.name)) {
    const XLSX = await import('xlsx');
    const wb = XLSX.read(await file.arrayBuffer());
    const tabs = wb.SheetNames.map((tab) => ({
      ...tidy(XLSX.utils.sheet_to_json(wb.Sheets[tab], { header: 1, raw: false, defval: '' }) as unknown[][], file.name),
      tab,
    }));
    return combineTabs(tabs, file.name);
  }
  return [parseText(await file.text(), file.name)];
}

const DEFAULT_TAB = /^(sheet|tab|worksheet|page)\s*\d*$/i;
const TERM = /(?<![a-z])(michaelmas|lent|summer|autumn|spring|trinity|hilary|advent|christmas|easter|interim|end[ -]of[ -]year)(?![a-z])/i;
const YEAR = /20\d{2}(?:\s*[-/]\s*\d{2,4})?/;

/**
 * Join the tabs of a workbook. Tabs with the same columns become one import; where the
 * tab names say something (a set code, or a cycle such as "Lent 2026") and no column
 * already holds it, the tab name is kept as an extra column. Tabs laid out differently
 * are returned separately, to be imported one after another.
 */
export function combineTabs(tabs: Sheet[], fileName: string): Sheet[] {
  const headed = tabs.filter((t) => t.headers.length);
  if (headed.length <= 1) return [{ ...(headed[0] ?? tabs[0] ?? { name: fileName, headers: [], rows: [] }), tab: undefined }];
  const filled = headed.filter((t) => t.rows.length);
  const pool = filled.length ? filled : headed.slice(0, 1);
  if (pool.length === 1) return [{ ...pool[0], tab: undefined }];
  const sig = signature(pool[0].headers);
  if (!pool.every((t) => signature(t.headers) === sig)) return pool.map((t) => ({ ...t, name: `${fileName}: ${t.tab}` }));

  const names = pool.map((t) => t.tab ?? '');
  const mapped = new Set(Object.values(autoMap(pool[0].headers)));
  const meaningful = names.every((n) => n.trim() && !DEFAULT_TAB.test(n.trim()));
  let extra = '';
  if (meaningful && names.every((n) => TERM.test(n) || YEAR.test(n))) extra = mapped.has('cycle') ? '' : 'Report cycle';
  else if (meaningful) extra = mapped.has('set') ? '' : 'Set';
  const width = pool[0].headers.length;
  const pad = (r: string[]) => [...r, ...Array(Math.max(0, width - r.length)).fill('')].slice(0, width);
  return [{
    name: `${fileName} (${pool.length} tabs)`,
    headers: extra ? [...pool[0].headers, extra] : pool[0].headers,
    rows: pool.flatMap((t, i) => t.rows.map((r) => (extra ? [...pad(r), names[i]] : r))),
    ...(pool[0].title ? { title: pool[0].title } : {}),
  }];
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A cycle name such as "Lent 2026" read from a title line or a file name; '' when there is no term and year. */
export function guessCycleName(...texts: (string | undefined)[]): string {
  for (const raw of texts) {
    if (!raw) continue;
    const t = raw.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/_+/g, ' ');
    const term = t.match(TERM);
    const year = t.match(YEAR);
    if (term && year) return `${cap(term[1].replace(/-/g, ' ').toLowerCase())} ${year[0].replace(/\s+/g, '')}`;
  }
  return '';
}

/** Whether two cycle names mean the same round of reports, so "Lent 2025-26" finds "Lent 2026". */
export function sameCycle(a: string, b: string): boolean {
  if (a.trim().toLowerCase() === b.trim().toLowerCase()) return true;
  const ga = guessCycleName(a);
  const gb = guessCycleName(b);
  const term = (g: string) => g.replace(/\s*20\d.*$/, '').toLowerCase();
  return !!ga && !!gb && term(ga) === term(gb) && guessDate(ga, '') === guessDate(gb, '');
}

/** A set code such as 9H2 or 10A1 in a file name, offered as the set name when the file has no set column. */
export function setFromName(name: string): string {
  const m = name.replace(/\.[a-z0-9]{2,4}$/i, '').match(/(?<![a-z0-9])(\d{1,2}(?!st|nd|rd|th)[a-z]{1,3}\d{0,2}(?:\/[a-z]{1,4}\d{0,2})?)(?![a-z0-9])/i);
  return m ? m[1] : '';
}

export interface Row {
  isamsId: string;
  forename: string;
  preferred: string;
  surname: string;
  gender: Gender | '';
  /** True when the teacher picked the pronouns by hand (for example while checking a screenshot). */
  genderByHand?: boolean;
  year: string;
  form: string;
  house: string;
  set: string;
  subject: string;
  cycle: string;
  author: string;
  comment: string;
  grades: Record<string, string>;
}

export function splitName(full: string): { forename: string; surname: string } {
  const f = full.trim();
  if (f.includes(',')) {
    const [s, rest] = f.split(',');
    return { surname: s.trim(), forename: rest.trim().split(/\s+/)[0] ?? '' };
  }
  const parts = f.split(/\s+/);
  if (parts.length === 1) return { forename: parts[0], surname: '' };
  return { forename: parts[0], surname: parts.slice(1).join(' ') };
}

export function parseGender(g: string): Gender | '' {
  const s = g.trim().toLowerCase();
  if (!s) return '';
  if (['m', 'male', 'boy', 'b'].includes(s)) return 'm';
  if (['f', 'female', 'girl', 'g'].includes(s)) return 'f';
  return 'x';
}

export function toRows(sheet: Sheet, mapping: Record<string, Target>): Row[] {
  const out: Row[] = [];
  for (const r of sheet.rows) {
    const row: Row = {
      isamsId: '', forename: '', preferred: '', surname: '', gender: '', year: '', form: '', house: '',
      set: '', subject: '', cycle: '', author: '', comment: '', grades: {},
    };
    let full = '';
    sheet.headers.forEach((h, i) => {
      const v = r[i] ?? '';
      const t = mapping[h] ?? 'ignore';
      if (t === 'ignore' || !v) return;
      if (t === 'grade') row.grades[h] = v;
      else if (t === 'fullName') full = v;
      else if (t === 'gender') row.gender = parseGender(v);
      else row[t] = v;
    });
    if (full && !row.forename && !row.surname) Object.assign(row, splitName(full));
    else if (full && !row.surname) row.surname = splitName(full).surname;
    if (row.forename || row.surname || row.isamsId) out.push(row);
  }
  return out;
}

/** Best guess at when a cycle fell, from a name such as "Lent 2026" or "2025-26 Summer". */
export function guessDate(name: string, fallback: string): string {
  const y = name.match(/(20\d{2})(?:\s*[-/]\s*(\d{2,4}))?/);
  if (!y) return fallback;
  const first = Number(y[1]);
  const second = y[2] ? (y[2].length === 2 ? Math.floor(first / 100) * 100 + Number(y[2]) : Number(y[2])) : first;
  const n = name.toLowerCase();
  if (/michaelmas|autumn|advent|christmas|winter/.test(n)) return `${first}-12-10`;
  if (/lent|spring|easter|hilary/.test(n)) return `${second}-03-25`;
  if (/summer|trinity|end of year/.test(n)) return `${second}-07-01`;
  return `${second}-06-01`;
}

export function buildExport(
  reports: Report[],
  pupils: Map<string, Pupil>,
  groups: Map<string, Group>,
  cfg: ExportCfg,
  cycleName = '',
): { headers: string[]; rows: string[][] } {
  const list = reports
    .filter((r) => (cfg.finalOnly ? r.status === 'final' : r.text.trim()))
    .map((r) => ({ r, p: pupils.get(r.pupilId) }))
    .filter((x): x is { r: Report; p: Pupil } => !!x.p)
    .sort((a, b) => a.p.surname.localeCompare(b.p.surname) || knownAs(a.p).localeCompare(knownAs(b.p)));

  if (cfg.template) {
    // Follow the school's template column for column; anything the app does not hold is left blank.
    const { headers, mapping } = cfg.template;
    const cell = (h: string, r: Report, p: Pupil): string => {
      switch (mapping[h] as Target) {
        case 'isamsId': return p.isamsId;
        case 'forename': return p.forename;
        case 'preferred': return p.preferred;
        case 'surname': return p.surname;
        case 'fullName': return `${p.surname}, ${p.forename}`;
        case 'gender': return p.gender === 'm' ? 'M' : p.gender === 'f' ? 'F' : '';
        case 'year': return p.year;
        case 'form': return p.form;
        case 'house': return p.house;
        case 'set': return groups.get(r.groupId)?.name ?? '';
        case 'subject': return r.subject;
        case 'cycle': return cycleName;
        case 'author': return r.author;
        case 'comment': return r.text.trim();
        case 'grade': return r.grades[h] ?? '';
        default: return '';
      }
    };
    return { headers, rows: list.map(({ r, p }) => headers.map((h) => cell(h, r, p))) };
  }

  const gradeKeys = cfg.includeGrades ? [...new Set(list.flatMap(({ r }) => Object.keys(r.grades)))] : [];
  const headers = [
    cfg.idHeader,
    ...(cfg.includeNames ? ['Forename', 'Surname', 'Set', 'Subject'] : []),
    ...gradeKeys,
    cfg.commentHeader,
  ];
  const rows = list.map(({ r, p }) => [
    p.isamsId,
    ...(cfg.includeNames ? [p.forename, p.surname, groups.get(r.groupId)?.name ?? '', r.subject] : []),
    ...gradeKeys.map((k) => r.grades[k] ?? ''),
    r.text.trim(),
  ]);
  return { headers, rows };
}

function save(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function downloadCsv(headers: string[], rows: string[][], name: string) {
  save(new Blob(['﻿' + Papa.unparse([headers, ...rows])], { type: 'text/csv;charset=utf-8' }), name);
}

export async function downloadXlsx(headers: string[], rows: string[][], name: string) {
  const XLSX = await import('xlsx');
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Reports');
  save(new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })]), name);
}
