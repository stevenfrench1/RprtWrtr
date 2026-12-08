import type { Gender } from '../types';
import { parseGender, splitName } from './isams';
import { isForename } from './names';

/** A word as read from a screenshot, with where it sat on the image. */
export interface Word {
  text: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  conf: number;
}

export interface Cell {
  text: string;
  x: number; // left edge on the image
  conf: number; // lowest word confidence in the cell, 0-100
}

export interface ReadRow {
  cells: Cell[];
  h: number; // typical text height, for judging what counts as the same column
}

export type NameOrder = 'forenameFirst' | 'surnameFirst';

export interface ReadPupil {
  forename: string;
  surname: string;
  isamsId: string;
  gender: Gender | '';
  byHand?: boolean; // the teacher chose the pronouns in the review table
  unsure: boolean;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

/**
 * Rebuild the table from loose words: words on the same level form a row, and
 * a wide horizontal gap starts a new cell. Reading order from the recogniser
 * is ignored because it often reads tables a column at a time.
 */
export function wordsToRows(words: Word[]): ReadRow[] {
  const ws = words.filter((w) => w.text.trim() && /[\p{L}\p{N}]/u.test(w.text));
  if (!ws.length) return [];
  const h = median(ws.map((w) => w.y1 - w.y0)) || 12;
  const sorted = [...ws].sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2);
  const lines: Word[][] = [];
  let centre = -Infinity;
  for (const w of sorted) {
    const c = (w.y0 + w.y1) / 2;
    if (Math.abs(c - centre) > h * 0.7) lines.push([]);
    const line = lines[lines.length - 1];
    line.push(w);
    centre = line.reduce((a, x) => a + (x.y0 + x.y1) / 2, 0) / line.length;
  }
  return lines.map((line) => {
    line.sort((a, b) => a.x0 - b.x0);
    const cells: Cell[] = [];
    let prev: Word | null = null;
    for (const w of line) {
      const last = cells[cells.length - 1];
      if (!prev || w.x0 - prev.x1 > h * 1.1) cells.push({ text: w.text, x: w.x0, conf: w.conf });
      else {
        last.text += ` ${w.text}`;
        last.conf = Math.min(last.conf, w.conf);
      }
      prev = w;
    }
    return { cells, h };
  });
}

const HEADER = /^(forename|surname|first ?name|last ?name|full ?name|name|pupil|student|preferred( name)?|known as|gender|sex|school ?id|pupil ?id|id|form|house|year|set|class|dob|date of birth)s?$/i;
const NAMEISH = /^[\p{L}][\p{L}'’.\- ,]*$/u;
const NOT_NAME = /^(year|yr|form|house|set|class|boarding|day|male|female|boy|girl|yes|no|n\/a|present|absent)\b/i;
const ID = /^[A-Za-z]{0,3}\d{3,}$/;
const GENDER = /^(m|f|male|female|boy|girl)$/i;

const clean = (c: string) =>
  c
    .replace(/^[\s|[\](){}_—–•·°□☐☑✓✔*:;.,-]+/, '')
    .replace(/[\s|[\](){}_—–•·°□☐☑✓✔*:;]+$/, '')
    .replace(/^\d{1,3}[.)]?\s+(?=\p{L})/u, '') // a row number run into the name
    .replace(/\s+/g, ' ')
    .trim();

const title = (s: string) =>
  s === s.toUpperCase() && s.length > 1
    ? s.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())
    : s;

const isName = (c: string) => c.length >= 3 && NAMEISH.test(c) && !NOT_NAME.test(c) && !HEADER.test(c);

interface Grid {
  data: Cell[][]; // data[row][col]; empty text where a row has nothing in that column
  roles: Record<'forename' | 'surname' | 'full' | 'id' | 'gender', number>; // column index or -1
  split: number[]; // name columns when forename and surname are separate but which is which is unclear
}

/** Line the cells up into columns by their left edges and work out what each column holds. */
function toGrid(rows: ReadRow[]): Grid {
  const tol = (median(rows.map((r) => r.h)) || 12) * 1.5;
  const xs = rows.flatMap((r) => r.cells.map((c) => c.x)).sort((a, b) => a - b);
  const starts: number[] = [];
  for (const x of xs) if (!starts.length || x - starts[starts.length - 1] > tol) starts.push(x);
  const colOf = (x: number) => {
    let best = 0;
    for (let i = 1; i < starts.length; i++) if (Math.abs(starts[i] - x) < Math.abs(starts[best] - x)) best = i;
    return best;
  };
  let grid = rows.map((r) => {
    const out: Cell[] = starts.map(() => ({ text: '', x: 0, conf: 100 }));
    for (const c of r.cells) {
      const cell = out[colOf(c.x)];
      const text = clean(c.text);
      if (!text) continue;
      cell.text = cell.text ? `${cell.text} ${text}` : text;
      cell.conf = Math.min(cell.conf, c.conf);
    }
    return out;
  });

  const roles: Grid['roles'] = { forename: -1, surname: -1, full: -1, id: -1, gender: -1 };
  const head = grid.findIndex((r) => r.filter((c) => HEADER.test(c.text)).length >= Math.min(2, r.filter((c) => c.text).length || 9));
  if (head >= 0 && head < 3) {
    grid[head].forEach((c, i) => {
      const t = c.text.toLowerCase();
      if (/forename|first/.test(t)) roles.forename = i;
      else if (/surname|last/.test(t)) roles.surname = i;
      else if (/^(full ?name|name|pupil|student)s?$/.test(t)) roles.full = i;
      else if (/id$/.test(t)) roles.id = i;
      else if (/gender|sex/.test(t)) roles.gender = i;
    });
    grid = grid.slice(head + 1);
  }
  grid = grid.filter((r) => r.some((c) => c.text));
  const n = grid.length || 1;
  const frac = (i: number, test: (t: string) => boolean) => grid.filter((r) => test(r[i].text)).length / n;
  const cols = starts.map((_, i) => i);
  if (roles.id < 0) roles.id = cols.find((i) => frac(i, (t) => ID.test(t)) > 0.6) ?? -1;
  if (roles.gender < 0) roles.gender = cols.find((i) => frac(i, (t) => GENDER.test(t)) > 0.6) ?? -1;

  let split: number[] = [];
  if (roles.full < 0 && (roles.forename < 0 || roles.surname < 0)) {
    // Columns of names: mostly name-like and mostly different from row to row (which rules out House and Form).
    const cand = cols.filter((i) => {
      if (i === roles.id || i === roles.gender) return false;
      const distinct = new Set(grid.map((r) => r[i].text.toLowerCase()).filter(Boolean)).size / n;
      return frac(i, isName) > 0.6 && (n < 4 || distinct > 0.5);
    });
    const combined = cand.find((i) => frac(i, (t) => /[ ,]/.test(t)) > 0.5);
    if (combined !== undefined) roles.full = combined;
    else if (cand.length >= 2) {
      const known = (i: number) => frac(i, (t) => isForename(t));
      const f = roles.forename >= 0 ? roles.forename : [...cand].sort((a, b) => known(b) - known(a))[0];
      if (roles.forename >= 0 || known(f) >= 0.25) {
        roles.forename = f;
        if (roles.surname < 0) roles.surname = cand.filter((i) => i !== f).sort((a, b) => Math.abs(a - f) - Math.abs(b - f))[0];
      } else split = cand.slice(0, 2);
    } else if (cand.length === 1) roles.full = cand[0];
  }
  return { data: grid, roles, split };
}

const fullCells = (rows: ReadRow[]) => {
  const g = toGrid(rows);
  return g.roles.full >= 0 ? g.data.map((r) => r[g.roles.full].text).filter(isName) : [];
};

/** For lists with the whole name in one column: is it "Forename Surname" or "Surname Forename"? */
export function detectOrder(rows: ReadRow[]): NameOrder {
  let first = 0;
  let last = 0;
  for (const c of fullCells(rows)) {
    const t = c.replace(',', '').split(' ');
    if (t.length < 2) continue;
    if (isForename(t[0])) first++;
    if (isForename(t[t.length - 1])) last++;
  }
  return last > first ? 'surnameFirst' : 'forenameFirst';
}

export function rowsToPupils(rows: ReadRow[], order: NameOrder): ReadPupil[] {
  const { data, roles, split } = toGrid(rows);
  const out: ReadPupil[] = [];
  for (const r of data) {
    let forename = '';
    let surname = '';
    let conf = 100;
    const take = (i: number) => {
      conf = Math.min(conf, r[i].conf);
      return r[i].text;
    };
    if (roles.forename >= 0 && roles.surname >= 0) {
      forename = take(roles.forename).split(' ')[0];
      surname = take(roles.surname);
    } else if (split.length === 2) {
      const [a, b] = [take(split[0]), take(split[1])];
      [forename, surname] = order === 'forenameFirst' ? [a.split(' ')[0], b] : [b.split(' ')[0], a];
    } else if (roles.full >= 0) {
      const name = take(roles.full);
      if (name.includes(',')) ({ forename, surname } = splitName(name));
      else {
        const t = name.split(' ');
        if (t.length < 2) continue;
        if (order === 'forenameFirst') [forename, surname] = [t[0], t.slice(1).join(' ')];
        else {
          // "SURNAME Forename": a run of capitals is the surname; otherwise the last word is the forename.
          const caps = t.findIndex((w) => w !== w.toUpperCase());
          const cut = caps > 0 ? caps : t.length - 1;
          [surname, forename] = [t.slice(0, cut).join(' '), t[cut]];
        }
      }
    } else continue;
    forename = title(forename);
    surname = title(surname);
    if (!isName(`${forename} ${surname}`) || !forename || !surname) continue;
    const id = roles.id >= 0 ? r[roles.id].text : '';
    const g = roles.gender >= 0 ? r[roles.gender].text : '';
    out.push({ forename, surname, isamsId: ID.test(id) ? id : '', gender: GENDER.test(g) ? parseGender(g) : '', unsure: conf < 70 });
  }
  return out;
}

/** Screenshots are small; doubling them first reads noticeably better. */
async function enlarge(image: Blob): Promise<Blob | HTMLCanvasElement> {
  try {
    const bmp = await createImageBitmap(image);
    const scale = bmp.width < 1800 ? 2 : 1;
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width * scale;
    canvas.height = bmp.height * scale;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return canvas;
  } catch {
    return image;
  }
}

/** Read the text in an image. Runs entirely in the browser; the image is not sent anywhere. */
export async function readImage(image: Blob, onProgress: (fraction: number) => void): Promise<ReadRow[]> {
  const { createWorker, PSM } = await import('tesseract.js');
  const base = new URL('ocr/', document.baseURI).href;
  const worker = await createWorker('eng', 1, {
    workerPath: `${base}worker.min.js`,
    corePath: base,
    langPath: base,
    workerBlobURL: false,
    logger: (m: { status: string; progress: number }) => m.status === 'recognizing text' && onProgress(m.progress),
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, preserve_interword_spaces: '1' });
    const { data } = await worker.recognize(await enlarge(image), {}, { blocks: true });
    const words: Word[] = [];
    for (const b of data.blocks ?? [])
      for (const p of b.paragraphs)
        for (const l of p.lines)
          for (const w of l.words)
            words.push({ text: w.text, x0: w.bbox.x0, x1: w.bbox.x1, y0: w.bbox.y0, y1: w.bbox.y1, conf: w.confidence });
    return wordsToRows(words);
  } finally {
    await worker.terminate();
  }
}

export function imageFromClipboard(data: DataTransfer | null): File | null {
  for (const item of data?.items ?? []) if (item.type.startsWith('image/')) return item.getAsFile();
  for (const f of data?.files ?? []) if (f.type.startsWith('image/')) return f;
  return null;
}
