import { strFromU8, strToU8, unzipSync, zipSync, type Unzipped } from 'fflate';
import type { Kind, TemplateField, TemplateInfo, TemplateRow, TemplateSheet } from '../types';

/*
 * The spreadsheet iSAMS hands out for writing reports offline, read and filled in
 * place. iSAMS matches the upload on things a fresh workbook would not carry: the
 * unique stamp, hidden ID rows and columns, sheet names and a custom property. So
 * the export never rebuilds the file: it opens the original and changes only the
 * cells that take comments and grades, leaving every other byte where it was.
 */

// ---------- a little XML, enough for SpreadsheetML ----------

const ENT: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
export const unxml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
    e[0] === '#'
      ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
      : ENT[e] ?? m,
  );
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

interface El {
  name: string; // as written, with any namespace prefix
  attrs: Record<string, string>;
  rawAttrs: string;
  inner: string | null; // null when self-closing
  start: number;
  end: number;
}

/** Every element with this local name, in order. Assumes it does not nest inside itself. */
function elements(xml: string, name: string): El[] {
  const re = new RegExp(`<((?:[\\w.-]+:)?${name})(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</\\1\\s*>)`, 'g');
  const out: El[] = [];
  for (const m of xml.matchAll(re)) {
    const raw = m[2] ?? '';
    const attrs: Record<string, string> = {};
    for (const a of raw.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = unxml(a[2] ?? a[3] ?? '');
    out.push({ name: m[1], attrs, rawAttrs: raw, inner: m[3] ?? null, start: m.index!, end: m.index! + m[0].length });
  }
  return out;
}

/** An attribute by local name, whatever prefix it was written with. */
function attr(a: Record<string, string>, name: string): string | undefined {
  if (name in a) return a[name];
  const k = Object.keys(a).find((k) => k.split(':').pop() === name);
  return k ? a[k] : undefined;
}

const prefixOf = (name: string) => (name.includes(':') ? name.slice(0, name.indexOf(':') + 1) : '');

/** Text of a shared string or inline string, leaving out phonetic guides. */
function textOf(inner: string): string {
  const s = inner.replace(/<(?:[\w.-]+:)?rPh\b[\s\S]*?<\/(?:[\w.-]+:)?rPh>/g, '');
  return elements(s, 't').map((t) => unxml(t.inner ?? '')).join('');
}

// ---------- cell references ----------

export const colNum = (letters: string) => [...letters.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
export function colName(n: number): string {
  let s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
function splitRef(ref: string): { col: number; row: number } | null {
  const m = /^\$?([A-Z]{1,3})\$?(\d+)$/i.exec(ref.trim());
  return m ? { col: colNum(m[1]), row: Number(m[2]) } : null;
}
interface Range { c1: number; r1: number; c2: number; r2: number }
function parseRange(ref: string): Range | null {
  const [a, b = a] = ref.replace(/\$/g, '').split(':');
  const cell = (s: string) => {
    const m = /^([A-Z]{0,3})(\d*)$/i.exec(s);
    return m ? { col: m[1] ? colNum(m[1]) : 0, row: m[2] ? Number(m[2]) : 0 } : null;
  };
  const x = cell(a);
  const y = cell(b);
  if (!x || !y) return null;
  return { c1: x.col || 1, r1: x.row || 1, c2: y.col || 16384, r2: y.row || 1048576 };
}

// ---------- reading the workbook ----------

type Grid = Map<number, Map<number, string>>;

interface Book {
  files: Unzipped;
  sheets: { name: string; path: string }[];
  shared: string[];
  sharedPath: string;
  names: Map<string, string>;
  date1904: boolean;
  grids: Map<string, Grid>;
}

const dirOf = (p: string) => p.slice(0, p.lastIndexOf('/') + 1);
function resolvePath(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = (dirOf(base) + target).split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.') out.push(p);
  }
  return out.join('/');
}
function rels(files: Unzipped, part: string): { id: string; type: string; path: string }[] {
  const relPath = `${dirOf(part)}_rels/${part.slice(part.lastIndexOf('/') + 1)}.rels`;
  const x = files[relPath] ? strFromU8(files[relPath]) : '';
  return elements(x, 'Relationship').map((r) => ({
    id: attr(r.attrs, 'Id') ?? '',
    type: attr(r.attrs, 'Type') ?? '',
    path: resolvePath(part, attr(r.attrs, 'Target') ?? ''),
  }));
}

function openBook(bytes: Uint8Array): Book {
  const files = unzipSync(bytes);
  const root = rels(files, '').find((r) => r.type.endsWith('/officeDocument'));
  const wbPath = root?.path || 'xl/workbook.xml';
  if (!files[wbPath]) throw new Error('This file is not an Excel workbook.');
  const wb = strFromU8(files[wbPath]);
  const wbRels = rels(files, wbPath);
  const sheets = elements(wb, 'sheet').map((s) => {
    const rid = Object.entries(s.attrs).find(([k]) => k.endsWith(':id'))?.[1] ?? '';
    return { name: attr(s.attrs, 'name') ?? '', path: wbRels.find((r) => r.id === rid)?.path ?? '' };
  }).filter((s) => s.path && files[s.path]);
  const sharedPath = wbRels.find((r) => r.type.endsWith('/sharedStrings'))?.path ?? '';
  const shared = sharedPath && files[sharedPath] ? elements(strFromU8(files[sharedPath]), 'si').map((si) => textOf(si.inner ?? '')) : [];
  const names = new Map(elements(wb, 'definedName').map((n) => [(attr(n.attrs, 'name') ?? '').toLowerCase(), unxml(n.inner ?? '')]));
  const pr = elements(wb, 'workbookPr')[0];
  return { files, sheets, shared, sharedPath, names, date1904: pr ? /^(1|true)$/.test(attr(pr.attrs, 'date1904') ?? '') : false, grids: new Map() };
}

function cellValue(c: El, shared: string[]): string {
  const t = attr(c.attrs, 't') ?? 'n';
  const inner = c.inner ?? '';
  if (t === 'inlineStr') return textOf(elements(inner, 'is')[0]?.inner ?? '');
  const v = elements(inner, 'v')[0];
  const raw = v ? unxml(v.inner ?? '') : '';
  if (t === 's') return shared[Number(raw)] ?? '';
  if (t === 'b') return raw === '1' ? 'TRUE' : 'FALSE';
  return raw;
}

function grid(book: Book, path: string): Grid {
  const hit = book.grids.get(path);
  if (hit) return hit;
  const x = strFromU8(book.files[path]);
  const data = /<(?:[\w.-]+:)?sheetData\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:[\w.-]+:)?sheetData\s*>)/.exec(x)?.[1] ?? '';
  const g: Grid = new Map();
  let rowNo = 0;
  for (const r of elements(data, 'row')) {
    rowNo = Number(attr(r.attrs, 'r')) || rowNo + 1;
    const cells = new Map<number, string>();
    let colNo = 0;
    for (const c of elements(r.inner ?? '', 'c')) {
      colNo = splitRef(attr(c.attrs, 'r') ?? '')?.col ?? colNo + 1;
      const v = cellValue(c, book.shared);
      if (v !== '') cells.set(colNo, v);
    }
    g.set(rowNo, cells);
  }
  book.grids.set(path, g);
  return g;
}

const at = (g: Grid, row: number, col: number) => g.get(row)?.get(col) ?? '';
const sortedRows = (g: Grid) => [...g.keys()].sort((a, b) => a - b);
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function serialToIso(v: string, date1904: boolean, withTime = false): string {
  const n = Number(v);
  if (!v || !Number.isFinite(n)) {
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(v);
    return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : v;
  }
  const ms = Math.round((n + (date1904 ? 1462 : 0) - 25569) * 864e5);
  const iso = new Date(ms).toISOString();
  return withTime ? iso.slice(0, 16) : iso.slice(0, 10);
}

/** Cells named by a list validation's source: a range, a range on another sheet, or a defined name. */
function listSource(book: Book, ref: string, here: string): string[] {
  let f = ref.trim().replace(/^=/, '');
  const named = book.names.get(f.toLowerCase());
  if (named) f = named.replace(/^=/, '');
  const m = /^(?:'((?:[^']|'')+)'|([^!'"]+))!(.+)$/.exec(f);
  const sheetName = m ? (m[1] ?? m[2]).replace(/''/g, "'") : here;
  const range = parseRange(m ? m[3] : f);
  const sheet = book.sheets.find((s) => s.name === sheetName);
  if (!range || !sheet) return [];
  const g = grid(book, sheet.path);
  const out: string[] = [];
  for (let r = range.r1; r <= Math.min(range.r2, range.r1 + 500); r++)
    for (let c = range.c1; c <= Math.min(range.c2, range.c1 + 50); c++) {
      const v = at(g, r, c).trim();
      if (v) out.push(v);
    }
  return out;
}

interface Validation {
  type: string;
  ranges: Range[];
  min: number;
  max: number;
  options: string[];
  allowBlank: boolean;
  prompt: string;
}

function validations(book: Book, x: string, sheetName: string): Validation[] {
  return elements(x, 'dataValidation').map((v) => {
    const inner = v.inner ?? '';
    const formula = (n: string) => (elements(inner, n)[0]?.inner ?? '').replace(/<[^>]+>/g, '').trim();
    const f1 = unxml(formula('formula1'));
    const f2 = unxml(formula('formula2'));
    const sqref = attr(v.attrs, 'sqref') ?? unxml(elements(inner, 'sqref')[0]?.inner ?? '');
    const type = attr(v.attrs, 'type') ?? '';
    const op = attr(v.attrs, 'operator') ?? 'between';
    const a = Number(f1);
    const b = Number(f2);
    let min = 0;
    let max = 0;
    if (type === 'textLength' || type === 'whole' || type === 'decimal') {
      if (op === 'between') { min = a; max = b; }
      else if (op === 'lessThanOrEqual') max = a;
      else if (op === 'lessThan') max = a - (type === 'decimal' ? 0 : 1);
      else if (op === 'greaterThanOrEqual') min = a;
      else if (op === 'greaterThan') min = a + (type === 'decimal' ? 0 : 1);
      else if (op === 'equal') min = max = a;
    }
    let options: string[] = [];
    if (type === 'list')
      options = /^".*"$/s.test(f1) ? f1.slice(1, -1).split(',').map((s) => s.trim()).filter(Boolean) : listSource(book, f1, sheetName);
    return {
      type,
      ranges: sqref.split(/\s+/).map(parseRange).filter((r): r is Range => !!r),
      min: Number.isFinite(min) ? min : 0,
      max: Number.isFinite(max) ? max : 0,
      options,
      allowBlank: /^(1|true)$/.test(attr(v.attrs, 'allowBlank') ?? ''),
      prompt: [...new Set([attr(v.attrs, 'prompt'), attr(v.attrs, 'error')].filter(Boolean))].join(' '),
    };
  });
}

const DETAIL: Record<string, keyof TemplateRow | 'meta'> = {
  schoolid: 'isamsId', pupilid: 'isamsId', txtschoolid: 'isamsId', studentid: 'isamsId',
  forename: 'forename', firstname: 'forename', txtforename: 'forename',
  preferredname: 'preferred', preferredforename: 'preferred', knownas: 'preferred', txtpreferredname: 'preferred',
  surname: 'surname', lastname: 'surname', txtsurname: 'surname',
  gender: 'gender', sex: 'gender', txtgender: 'gender',
  house: 'house', boardinghouse: 'house', academichouse: 'house', txtboardinghouse: 'house',
  form: 'form', tutorgroup: 'form', txtform: 'form',
  year: 'year', ncyear: 'year', yeargroup: 'year', intncyear: 'year',
  progress: 'meta', status: 'meta', fullname: 'meta', name: 'meta', set: 'meta', setcode: 'meta',
  // iSAMS's own bookkeeping: the report it already holds for the pupil, and that report's version.
  tblreportstoreid: 'store', reportstoreid: 'store', intversion: 'version',
};
const ID_HEADS = new Set(['schoolid', 'pupilid', 'txtschoolid', 'studentid']);

export function guessKind(title: string): Kind {
  if (/house/i.test(title)) return 'house';
  if (/tutor/i.test(title)) return 'tutor';
  return 'subject';
}

function readSheet(book: Book, name: string, path: string): TemplateSheet | null {
  const g = grid(book, path);
  const rows = sortedRows(g);
  const headerRow = rows.find((r) => [...(g.get(r)?.values() ?? [])].some((v) => ID_HEADS.has(squash(v))));
  if (!headerRow) return null;
  const x = strFromU8(book.files[path]);
  const vals = validations(book, x, name);
  const head = [...(g.get(headerRow) ?? new Map<number, string>())].sort((a, b) => a[0] - b[0]);

  // Columns under a merged "Pupil Details" heading are details, not fields.
  let detailEnd = 0;
  for (const m of elements(x, 'mergeCell')) {
    const r = parseRange(attr(m.attrs, 'ref') ?? '');
    if (r && r.r1 < headerRow && /pupil|student|detail/i.test(at(g, r.r1, r.c1))) detailEnd = Math.max(detailEnd, r.c2);
  }
  const idCol = head.find(([, h]) => ID_HEADS.has(squash(h)))![0];
  const details = new Map<number, keyof TemplateRow | 'meta'>();
  const fields: TemplateField[] = [];
  for (const [c, h] of head) {
    const s = squash(h);
    const v = vals.find((v) => v.ranges.some((r) => c >= r.c1 && c <= r.c2 && r.r2 > headerRow));
    // iSAMS's own bookkeeping columns are named like code: tblReportStoreID, intVersion.
    const known = DETAIL[s] ?? (/^(tbl|int|txt)[A-Z]/.test(h.trim()) && !v ? 'meta' : undefined);
    if (known || c < idCol || (c <= detailEnd && !v)) {
      details.set(c, known ?? 'meta');
      continue;
    }
    // Hidden rows above the heading carry iSAMS's own IDs and the field's type.
    const meta = rows.filter((r) => r < headerRow).map((r) => at(g, r, c)).filter(Boolean);
    fields.push({
      col: colName(c),
      title: h.trim(),
      role: 'grade',
      min: v?.type === 'textLength' ? v.min : 0,
      max: v?.type === 'textLength' ? v.max : 0,
      required: !!v && (/required/i.test(v.prompt) || (v.type === 'textLength' && v.min > 0 && !v.allowBlank)),
      options: v?.options ?? [],
      numeric: v?.type === 'whole' || v?.type === 'decimal',
      numMin: v && v.type !== 'textLength' && v.type !== 'list' && v.min ? v.min : undefined,
      numMax: v && v.type !== 'textLength' && v.type !== 'list' && v.max ? v.max : undefined,
      prompt: v?.prompt ?? '',
      meta,
    });
  }
  // One field is the report itself: the first with a length rule, else the first that says comment.
  const comment =
    fields.find((f) => f.max > 0 || f.min > 0) ??
    fields.find((f) => !f.options.length && !f.numeric && /comment|report|remark/i.test([f.title, ...f.meta].join(' ')));
  if (comment) comment.role = 'comment';

  const out: TemplateRow[] = [];
  for (const r of rows.filter((r) => r > headerRow)) {
    const row: TemplateRow = { row: r, isamsId: '', forename: '', preferred: '', surname: '', gender: '', house: '', form: '', year: '', values: {} };
    for (const [c, key] of details) if (key !== 'meta' && key !== 'values' && key !== 'row') row[key] = at(g, r, c).trim();
    for (const f of fields) row.values[f.col] = at(g, r, colNum(f.col));
    if (row.isamsId || row.surname || row.forename) out.push(row);
  }

  // The set or house the sheet covers: the hidden first row names it; the sheet name is "1  Name T509".
  const a1 = at(g, 1, 1).trim();
  const fromName = name.replace(/^\d+\s+/, '').replace(/\s+T\d+$/i, '').trim() || name;
  const group = headerRow > 2 && a1 && !/^\d+$/.test(a1) && !/pupil details/i.test(a1) ? a1 : fromName;
  const b1 = at(g, 1, 2).trim();
  const title = comment?.title ?? fields[0]?.title ?? '';
  const kind = guessKind(title);
  return {
    name, path, group, kind,
    subject: kind === 'subject' && b1 && b1 !== a1 && !/^\d+$/.test(b1) ? b1 : '',
    fields, rows: out,
  };
}

function readInfo(book: Book): { info: TemplateInfo; listed: string[] } {
  const info: TemplateInfo = { title: '', teacher: '', cycleName: '', cycleId: '', start: '', end: '', printing: '', downloaded: '', reportType: '', staffCode: '', stamp: '' };
  const listed: string[] = [];
  for (const s of book.sheets) {
    const g = grid(book, s.path);
    const labels = new Map<string, string>();
    let inList = false;
    for (const r of sortedRows(g)) {
      const a = at(g, r, 1).trim();
      const b = at(g, r, 2).trim();
      if (inList) {
        if (a) listed.push(a);
        continue;
      }
      if (squash(a) === 'worksheets') inList = true;
      else if (a) labels.set(squash(a), b);
    }
    if (!labels.has('uniquestamp') && !labels.has('reportcycleid')) {
      listed.length = 0;
      continue;
    }
    const title = [...(g.get(sortedRows(g)[0])?.values() ?? [])][0] ?? '';
    const date = (k: string, t = false) => serialToIso(labels.get(k) ?? '', book.date1904, t);
    Object.assign(info, {
      title,
      teacher: /\bfor\s+(.+)$/i.exec(title)?.[1]?.trim() ?? '',
      cycleName: labels.get('reportcycle') ?? '',
      cycleId: labels.get('reportcycleid') ?? '',
      start: date('startdate'),
      end: date('enddate'),
      printing: date('printingdate'),
      downloaded: date('dateofdownload', true),
      reportType: labels.get('reporttype') ?? '',
      staffCode: labels.get('staffusercode') ?? '',
      stamp: labels.get('uniquestamp') ?? '',
    });
    break;
  }
  return { info, listed };
}

export interface ParsedTemplate {
  info: TemplateInfo;
  sheets: TemplateSheet[];
}

/** Read an iSAMS report template. Returns null for any other workbook. */
export function readTemplate(bytes: Uint8Array): ParsedTemplate | null {
  let book: Book;
  try {
    book = openBook(bytes);
  } catch {
    return null;
  }
  const { info, listed } = readInfo(book);
  const pool = listed.length ? book.sheets.filter((s) => listed.includes(s.name)) : book.sheets;
  const sheets = pool.map((s) => readSheet(book, s.name, s.path)).filter((s): s is TemplateSheet => !!s && s.fields.length > 0);
  // Without iSAMS's information sheet, a workbook only counts if its sheets carry iSAMS's hidden IDs.
  const isams = !!(info.stamp || info.cycleId) || book.sheets.some((s) => [...grid(book, s.path).values()].some((r) => [...r.values()].some((v) => squash(v) === 'tblreportstoreid')));
  return isams && sheets.length ? { info, sheets } : null;
}

// ---------- filling it in ----------

export interface FillCell {
  ref: string;
  value: string;
  numeric?: boolean;
}
export interface Fill {
  path: string;
  cells: FillCell[];
}

/** Characters XML cannot carry, and Windows line ends, out; nothing else changes. */
export const cleanText = (s: string) =>
  s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '').trim();

function setCell(x: string, ref: string, build: (keep: string, p: string) => string): string {
  const pos = splitRef(ref)!;
  const root = /<((?:[\w.-]+:)?)worksheet\b/.exec(x);
  const p = root?.[1] ?? '';
  const rows = elements(x, 'row');
  const row = rows.find((r) => Number(attr(r.attrs, 'r')) === pos.row);
  if (row) {
    const inner = row.inner ?? '';
    const innerStart = row.inner === null ? -1 : x.indexOf('>', row.start) + 1;
    const cells = elements(inner, 'c');
    const hit = cells.find((c) => (attr(c.attrs, 'r') ?? '').toUpperCase() === ref.toUpperCase());
    if (hit) {
      // Keep the cell's style and anything else on it; drop the old type, formula and value.
      const keep = hit.rawAttrs.replace(/\s(?:[\w.-]+:)?t\s*=\s*("[^"]*"|'[^']*')/g, '').replace(/\s+$/, '');
      return x.slice(0, innerStart + hit.start) + build(keep, prefixOf(hit.name)) + x.slice(innerStart + hit.end);
    }
    const cell = build(` r="${ref}"`, p);
    const after = cells.find((c) => (splitRef(attr(c.attrs, 'r') ?? '')?.col ?? 0) > pos.col);
    if (row.inner === null) {
      const open = x.slice(row.start, row.end).replace(/\s*\/>$/, '>');
      return x.slice(0, row.start) + open + cell + `</${row.name}>` + x.slice(row.end);
    }
    const at = innerStart + (after ? after.start : inner.length);
    return x.slice(0, at) + cell + x.slice(at);
  }
  const fresh = `<${p}row r="${pos.row}">${build(` r="${ref}"`, p)}</${p}row>`;
  const next = rows.find((r) => Number(attr(r.attrs, 'r')) > pos.row);
  if (next) return x.slice(0, next.start) + fresh + x.slice(next.start);
  const close = /<\/((?:[\w.-]+:)?sheetData)\s*>/.exec(x);
  if (close) return x.slice(0, close.index) + fresh + x.slice(close.index);
  return x.replace(/<((?:[\w.-]+:)?sheetData)(\s[^>]*)?\/>/, (_m, n: string, a = '') => `<${n}${a}>${fresh}</${n}>`);
}

/** The original workbook with these cells filled; every other part is passed through untouched. */
export function fillTemplate(bytes: Uint8Array, fills: Fill[]): Uint8Array {
  const book = openBook(bytes);
  const files = book.files;
  const ssXml = book.sharedPath && files[book.sharedPath] ? strFromU8(files[book.sharedPath]) : '';
  const added: string[] = [];
  for (const f of fills) {
    if (!files[f.path]) throw new Error(`The template has lost its sheet ${f.path}.`);
    let x = strFromU8(files[f.path]);
    for (const c of f.cells) {
      const value = cleanText(c.value);
      if (c.numeric && value !== '' && Number.isFinite(Number(value))) {
        x = setCell(x, c.ref, (keep, p) => `<${p}c${keep}><${p}v>${Number(value)}</${p}v></${p}c>`);
      } else if (ssXml) {
        const i = book.shared.length + added.push(value) - 1;
        x = setCell(x, c.ref, (keep, p) => `<${p}c${keep} t="s"><${p}v>${i}</${p}v></${p}c>`);
      } else {
        const space = /^\s|\s$|\n/.test(value) ? ' xml:space="preserve"' : '';
        x = setCell(x, c.ref, (keep, p) => `<${p}c${keep} t="inlineStr"><${p}is><${p}t${space}>${esc(value)}</${p}t></${p}is></${p}c>`);
      }
    }
    files[f.path] = strToU8(x);
  }
  if (added.length) {
    const p = prefixOf(/<((?:[\w.-]+:)?sst)\b/.exec(ssXml)?.[1] ?? 'sst');
    const si = added.map((s) => `<${p}si><${p}t xml:space="preserve">${esc(s)}</${p}t></${p}si>`).join('');
    let x = /<\/(?:[\w.-]+:)?sst\s*>/.test(ssXml)
      ? ssXml.replace(/<\/((?:[\w.-]+:)?sst)\s*>(?![\s\S]*<\/(?:[\w.-]+:)?sst)/, `${si}</$1>`)
      : ssXml.replace(/<((?:[\w.-]+:)?sst)(\s[^>]*?)?\s*\/>/, (_m, n: string, a = '') => `<${n}${a}>${si}</${n}>`);
    // Keep the table's totals true: references across every sheet, and distinct entries.
    const refs = book.sheets.reduce((n, s) => n + (strFromU8(files[s.path]).match(/<(?:[\w.-]+:)?c\b[^>]*?\st\s*=\s*"s"/g)?.length ?? 0), 0);
    const unique = book.shared.length + added.length;
    x = x.replace(/<((?:[\w.-]+:)?sst)\b([^>]*)>/, (_m, n: string, a: string) => {
      const set = (s: string, k: string, v: number) => (new RegExp(`\\s${k}\\s*=`).test(s) ? s.replace(new RegExp(`(\\s${k}\\s*=\\s*)("[^"]*"|'[^']*')`), `$1"${v}"`) : `${s} ${k}="${v}"`);
      return `<${n}${set(set(a, 'count', refs), 'uniqueCount', unique)}>`;
    });
    files[book.sharedPath] = strToU8(x);
  }
  return zipSync(files, { level: 6 });
}
