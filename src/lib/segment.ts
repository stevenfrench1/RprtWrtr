// Splits the text of a Word or PDF document into one report per pupil.
// Known pupils are the anchors; anything it is unsure of is flagged for the review screen.
import type { Group, Kind, Pupil } from '../types';
import type { Line } from './docs';
import { autoMap, splitName, type Sheet } from './isams';
import { isForename } from './names';

export interface Segment {
  /** The name as it was found in the document ('' if none). */
  name: string;
  pupilId: string;
  forename: string;
  surname: string;
  /** For a pupil not on file: the name the report uses where it is not the forename ('' if none). */
  preferred: string;
  kind: Kind | '';
  subject: string;
  author: string;
  text: string;
  grades: Record<string, string>;
  /** Why this one needs a look ('' if it does not). */
  unsure: string;
  /** Left unticked by default (a head's comment, say). */
  skip: boolean;
}

export const SUBJECTS = [
  'English Literature', 'English Language', 'English', 'Further Mathematics', 'Further Maths', 'Mathematics', 'Maths',
  'Combined Science', 'Science', 'Biology', 'Chemistry', 'Physics', 'Ancient History', 'History of Art', 'History', 'Geography',
  'French', 'Spanish', 'German', 'Latin', 'Classical Greek', 'Greek', 'Classical Civilisation', 'Classics', 'Mandarin', 'Italian',
  'Russian', 'Religious Studies', 'Religious Education', 'RS', 'RE', 'Divinity', 'Theology and Philosophy', 'Theology', 'Philosophy',
  'Art and Design', 'Art', 'Design and Technology', 'Design Technology', 'DT', 'Music', 'Drama', 'Theatre Studies',
  'Computer Science', 'Computing', 'ICT', 'Physical Education', 'PE', 'Games', 'Sport', 'PSHE', 'Economics', 'Business Studies',
  'Business', 'Politics', 'Psychology', 'Sociology', 'EPQ', 'Learning Support', 'Food Technology', 'Food and Nutrition',
  'Textiles', 'Photography', 'Dance', 'Media Studies', 'Citizenship', 'Wellbeing', 'Reasoning', 'Humanities',
];
const SUBJECT_RE = new RegExp(`^(${SUBJECTS.join('|')})(?:\\s*(?:[-–—:|,]|\\()\\s*(.{2,40}?)\\)?)?$`, 'i');
const TITLE = /^(Mr|Mrs|Ms|Miss|Dr|Mx|Prof|Rev|Fr|Sir)\b\.?/;
const TUTOR_RE = /^((form\s+)?tutor|form|pastoral)(['’]s)?(\s+(report|comments?|summary))?$/i;
const HOUSE_RE = /^(house\s?master|house\s?mistress|house\s?parent|hsm|house)(['’]s)?(\s+(report|comments?|summary))?$/i;
const HEAD_RE = /^(head\s?master|head\s?mistress|head|principal|head of (year|section|school|sixth form))(['’]s)?(\s+(report|comments?|summary))?$/i;
const LABEL_ONLY = /^(pupil|student|name|pupil name|student name|comments?|report|subject|teacher|grades?|effort|attainment)s?:?$/i;
const TERM_RE = /\b(Michaelmas|Lent|Trinity|Summer|Autumn|Spring|Advent|Easter|Christmas|Hilary)(?:\s+(?:Term|Half[- ]Term))?(?:\s+Reports?)?,?\s+(20\d\d(?:\s*[-/]\s*\d{2,4})?)/i;

interface Ref {
  name: string;
  pupilId: string;
  forename: string;
  surname: string;
}

type Order = 'fs' | 'sf';

const low = (s: string) => s.toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
const cap = (s: string) => (s === s.toUpperCase() && s.length > 1 ? s[0] + s.slice(1).toLowerCase() : s);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Capitalised words that open lines and sentences but are not anyone's name.
const NOT_NAMES = new Set(
  ('a an the this that these those his her he she they them their it its i we our you your my in on at of with without despite ' +
    'although though while whilst when where whether if over under after before during throughout to for from by and but or so yet ' +
    'moving looking going having being reflecting overall additionally however furthermore moreover also next now then there here ' +
    'well dear note notes summary overview target targets strengths weaknesses areas comment comments report reports progress effort ' +
    'attainment behaviour homework steps general introduction conclusion key class set form year term exam exams examination ' +
    'english maths mathematics science history geography french spanish german latin music drama mr mrs ms miss mx dr sir ' +
    'january february march july september october november december monday tuesday wednesday thursday friday saturday sunday ' +
    'michaelmas lent trinity autumn spring christmas easter half page pupil pupils student students name names teacher ' +
    'someone everyone anyone nobody everybody all each both many most some one')
    .split(' '),
);
// What follows a pupil's name when a sentence is about them.
const VERB = /^(has|had|is|was|should|must|needs?|can|could|will|would|may|might|continues|demonstrates|shows|works|made|makes|remains|achieved|achieves|engages|takes|brings|seems|appears|does|did|deserves|tends|enjoys|approaches|thrives|produces|writes|reads|listens|contributes|struggles|finds|loves|joined|settled|consistently|always|often|never|really|certainly|now)$/i;
const NAMEWORD = /^\p{Lu}[\p{L}'’-]*$/u;
const PARTICLE = /^(de|da|di|du|del|della|der|den|van|von|al|el|bin|ibn)$/;

const capWords = (t: string) => t.match(/\p{Lu}[\p{L}'’-]*/gu) ?? [];
const stem = (w: string) => w.toLowerCase().replace(/['’]s$/, '');
/** The same name, or a short form of it: Kate and Katherine, Freddie and Frederick, Rob and Robert. */
export function near(a: string, b: string) {
  if (a === b) return true;
  const n = Math.min(a.length, b.length);
  if (n >= 3 && (a.startsWith(b) || b.startsWith(a))) return true;
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  return i >= 4;
}
const mentions = (word: string, text: string) => capWords(text).some((x) => near(stem(x), word.toLowerCase()));

/** The name a paragraph opens with: "Imogen has…", "Felix, though…", "Hector's essays…". */
export function openingName(t: string): string {
  const m = t.match(/^(\p{Lu}[\p{L}-]+)(?:(['’]s)\s|(,)\s|\s+(\p{Ll}+)\b)/u);
  if (!m || NOT_NAMES.has(m[1].toLowerCase())) return '';
  return m[2] || m[3] || VERB.test(m[4] ?? '') ? m[1] : '';
}

/** One letter added, dropped or changed: a slip of the keyboard (Katharine for Katherine), not a different name. */
function typo(a: string, b: string) {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  if (Math.abs(x.length - y.length) > 1 || x === y) return false;
  let i = 0;
  while (i < x.length && x[i] === y[i]) i++;
  return x.slice(i + (x.length >= y.length ? 1 : 0)) === y.slice(i + (y.length >= x.length ? 1 : 0));
}

/** For a pupil not on file: the name the report calls them by when it never uses their forename (Sandy for Alexandra). */
export function usedName(forename: string, surname: string, text: string): string {
  if (!forename) return '';
  // "Freddie has been…" in a report that also says "Frederick's work": the opening name is the one to keep.
  const open = openingName(text);
  if (open && open !== forename && near(open.toLowerCase(), forename.toLowerCase()) && !typo(open, forename)) return open;
  if (new RegExp(`(?<![\\p{L}])${esc(forename)}(?![\\p{L}])`, 'u').test(text)) return '';
  const skip = new Set([forename, ...surname.split(/\s+/)].map((w) => w.toLowerCase()));
  const toks = text.match(/[\p{L}'’-]+|[.!?]/gu) ?? [];
  const count = new Map<string, number>();
  let first = '';
  toks.forEach((w, i) => {
    const name = w.replace(/['’]s$/, '');
    if (!NAMEWORD.test(name) || NOT_NAMES.has(name.toLowerCase()) || skip.has(name.toLowerCase()) || !VERB.test(toks[i + 1] ?? '')) return;
    count.set(name, (count.get(name) ?? 0) + 1);
    if (i === 0) first = name;
  });
  const [best, n] = [...count].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
  return best && !typo(best, forename) && (best === first || n >= 2 || best[0] === forename[0]) ? best : '';
}

const tidyName = (s: string) =>
  s
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s*[,;]?\s*\b(year|yr|form|set|class)\s+\w+\s*$/i, '')
    .replace(/\s+\d{1,2}[A-Za-z]{0,3}\d?\s*$/, '')
    .replace(/\s+\d{3,}\s*$/, '')
    .replace(/[.:;,\s]+$/, '')
    .trim();

/** A line that could be nothing but a pupil's name: one to four capitalised words. */
function nameish(raw: string): string {
  const s = tidyName(raw);
  if (!s || s.length > 40 || section(s) || LABEL_ONLY.test(s)) return '';
  const words = s.replace(',', ' ').split(/\s+/).filter(Boolean);
  if (words.length > 4 || !words.every((w) => NAMEWORD.test(w) || PARTICLE.test(w)) || words.every((w) => PARTICLE.test(w))) return '';
  return words.some((w) => NOT_NAMES.has(w.toLowerCase())) ? '' : s;
}

function partsOf(s: string, order: Order): { forename: string; surname: string } {
  if (s.includes(',')) {
    const n = splitName(s);
    return { forename: cap(n.forename), surname: n.surname.split(' ').map(cap).join(' ') };
  }
  const w = s.split(/\s+/).map(cap);
  if (w.length === 1) return { forename: w[0], surname: '' };
  return order === 'sf' ? { forename: w[w.length - 1], surname: w.slice(0, -1).join(' ') } : { forename: w[0], surname: w.slice(1).join(' ') };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const CYCLE_IN_NAME = new RegExp(
  '(?<![a-z])(michaelmas|lent|trinity|summer|autumn|spring|advent|easter|christmas|hilary|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?![a-z])' +
    '(?:\\s*(?:term|half[- ]?term))?[\\s-]*(20\\d\\d(?:\\s*[-/]\\s*\\d{2,4})?|\\d{4})(?!\\d)',
  'i',
);

/** The report cycle a file name points to: "Set_9_Dec-2324.docx" is December 2023, "Y10_June2324" June 2024. */
export function cycleFromName(file: string): string {
  const m = file.replace(/\.[a-z0-9]+$/i, '').replace(/[_.]+/g, ' ').match(CYCLE_IN_NAME);
  if (!m) return '';
  const word = m[1].toLowerCase();
  const y = m[2].replace(/\s+/g, '');
  let first: number;
  let second: number;
  const pair = y.match(/^(\d{2})(\d{2})$/);
  const span = y.match(/^(20\d\d)[-/](\d{2,4})$/);
  if (/^20\d\d$/.test(y)) first = second = Number(y);
  else if (pair && Number(pair[2]) === Number(pair[1]) + 1) [first, second] = [2000 + Number(pair[1]), 2000 + Number(pair[2])];
  else if (span) [first, second] = [Number(span[1]), Number(span[2].length === 2 ? span[1].slice(0, 2) + span[2] : span[2])];
  else return '';
  const month = MONTHS.findIndex((x) => x.toLowerCase().startsWith(word.slice(0, 3)) && !/^(summer|spring)$/.test(word));
  if (month >= 0) return `${MONTHS[month]} ${month >= 8 ? first : second}`;
  return `${word[0].toUpperCase()}${word.slice(1)} ${/michaelmas|autumn|advent|christmas/.test(word) ? first : second}`;
}

/** A file of notes rather than finished reports, going by its name. */
export const looksLikeNotes = (file: string) => /(^|[^a-z])(notes?|jottings)([^a-z]|$)/i.test(file.replace(/\.[a-z0-9]+$/i, ''));

/** The subject most of the reports mention, for a document that never names it outright. */
function guessSubject(segs: Segment[]): string {
  if (segs.length < 2 || segs.some((s) => s.subject || (s.kind && s.kind !== 'subject'))) return '';
  const counts = new Map<string, number>();
  for (const s of segs)
    for (const sub of SUBJECTS) if (sub.length > 3 && new RegExp(`\\b${esc(sub)}\\b`).test(s.text)) counts.set(sub, (counts.get(sub) ?? 0) + 1);
  const [top, next] = [...counts].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length);
  return top && top[1] >= 2 && top[1] >= segs.length * 0.15 && (!next || top[1] > 2 * next[1]) ? top[0] : '';
}

export function section(t: string): { kind: Kind; subject: string; author: string; skip: boolean } | null {
  const s = t.replace(/\s*:\s*$/, '').trim();
  if (s.length > 70 || !/^[A-Z]/.test(s)) return null;
  if (TUTOR_RE.test(s)) return { kind: 'tutor', subject: '', author: '', skip: false };
  if (HOUSE_RE.test(s)) return { kind: 'house', subject: '', author: '', skip: false };
  if (HEAD_RE.test(s)) return { kind: 'house', subject: '', author: '', skip: true };
  // "Year 9 History" and "History reports" are titles for a subject too.
  const m = s.replace(/^(year|yr)\s*\d+\s+/i, '').replace(/\s+reports?$/i, '').match(SUBJECT_RE);
  if (!m) return null;
  const rest = (m[2] ?? '').trim();
  const person = TITLE.test(rest) || /^([A-Z][\w'’.-]*\s?){1,3}$/.test(rest);
  if (rest && !person && !/\d/.test(rest)) return null;
  return { kind: 'subject', subject: SUBJECTS.find((x) => x.toLowerCase() === m[1].toLowerCase()) ?? m[1], author: person && !/\d/.test(rest) ? rest : '', skip: false };
}

/** A whole document that is really a table with headings (name, comment and so on): read it as a spreadsheet. */
export function tableSheet(lines: Line[], name: string): Sheet | null {
  const rows = lines.filter((l) => l.cells && l.cells.length >= 2).map((l) => l.cells!);
  if (rows.length < 2 || rows.length < lines.length * 0.6) return null;
  const got = Object.values(autoMap(rows[0]));
  const named = got.includes('fullName') || (got.includes('forename') && got.includes('surname'));
  if (!named || !got.includes('comment')) return null;
  const headers = rows[0].map((h, i) => h || `Column ${i + 1}`);
  return { name, headers, rows: rows.slice(1).map((r) => headers.map((_, i) => r[i] ?? '')) };
}

export interface Reading {
  segments: Segment[];
  /** The report cycle the document or its file name gives ('' if neither does). */
  cycle: string;
  /** The subject most of the reports mention, where the document never names it ('' if unclear). */
  subject: string;
}

export function segment(lines: Line[], pupils: Pupil[], hint = '', groups: Group[] = []): Reading {
  const forms = new Map<string, Pupil>();
  const firsts = new Map<string, Pupil[]>();
  const byFirst = new Map<string, Pupil[]>();
  for (const p of pupils) {
    for (const f of new Set([p.forename, p.preferred].filter(Boolean))) {
      // A pupil on file under a first name alone is matched only by first name, and flagged as such.
      if (p.surname) for (const k of [`${f} ${p.surname}`, `${p.surname} ${f}`, `${p.surname}, ${f}`]) forms.set(low(k), p);
      firsts.set(f, [...(firsts.get(f) ?? []), p]);
      byFirst.set(f.toLowerCase(), [...(byFirst.get(f.toLowerCase()) ?? []), p]);
    }
  }
  const refOf = (p: Pupil): Ref => ({ name: `${p.preferred || p.forename} ${p.surname}`, pupilId: p.id, forename: p.forename, surname: p.surname });
  const known = (s: string): Pupil | undefined => {
    const k = low(s);
    if (forms.has(k)) return forms.get(k);
    const w = k.replace(',', ' ').split(' ').filter(Boolean);
    if (w.length < 3 || w.length > 5) return undefined;
    // Middle names: try the first and last words, and "Surname, Forename Middle".
    return forms.get(`${w[0]} ${w[w.length - 1]}`) ?? forms.get(`${w[0]} ${w[1]}`);
  };
  // Where a document gives first names only, the set that most of them belong to settles who is who.
  let pool: Set<string> | null = null;
  const poolFor = (names: string[]) => {
    if (!groups.length || names.length < 2) return null;
    let best: Group | null = null;
    let top = 0;
    for (const g of groups) {
      const ids = new Set(g.pupilIds);
      const n = names.filter((f) => (byFirst.get(f.toLowerCase()) ?? []).some((p) => ids.has(p.id))).length;
      if (n > top) [best, top] = [g, n];
    }
    return best && top >= Math.max(2, names.length / 2) ? new Set((best as Group).pupilIds) : null;
  };
  const firstOnFile = (f: string) => {
    const all = byFirst.get(f.toLowerCase()) ?? [];
    const inPool = pool && all.length > 1 ? all.filter((p) => pool!.has(p.id)) : [];
    return inPool.length ? inPool : all;
  };
  /** A pupil given by first name alone. */
  // A first name alone is trusted only when most of the document's first names are on file (its set, or the
  // notes that went with it). Otherwise a stray Oliver on file is another child, and the pupil is new.
  let trustFirst = false;
  const trust = (names: string[]) => names.length > 0 && names.filter((f) => firstOnFile(f).length > 0).length >= 0.6 * names.length;
  const byFirstName = (f: string): { ref: Ref; unsure: string } => {
    const hits = firstOnFile(f);
    if (!trustFirst) return { ref: { name: f, pupilId: '', forename: f, surname: '' }, unsure: hits.length ? `First name only; another ${f} is on file` : 'First name only' };
    if (hits.length === 1) return { ref: refOf(hits[0]), unsure: 'Matched by first name' };
    // Notes and reports that both give first names only: the pupil added from the other one.
    const bare = hits.filter((p) => !p.surname);
    if (bare.length === 1) return { ref: refOf(bare[0]), unsure: 'Matched by first name' };
    return {
      ref: { name: f, pupilId: '', forename: f, surname: '' },
      unsure: hits.length === 2 ? 'Two pupils share this name' : hits.length > 2 ? `${hits.length} pupils share this name` : 'First name only',
    };
  };
  const WORD = /^[A-Z][A-Za-z'’-]*$/;
  const fresh = (s: string, labelled: boolean): Ref | null => {
    const words = s.replace(',', ' ').split(/\s+/).filter(Boolean);
    if (words.length < 2 || words.length > 4 || !words.every((w) => WORD.test(w)) || section(s)) return null;
    const n = splitName(s.includes(',') ? s : words.map(cap).join(' '));
    if (!labelled && !isForename(n.forename) && !(s.includes(',') && isForename(cap(n.forename)))) return null;
    const forename = cap(n.forename);
    const surname = n.surname.split(' ').map(cap).join(' ');
    if (!forename || !surname) return null;
    return { name: `${forename} ${surname}`, pupilId: '', forename, surname };
  };
  /** Is this line a pupil's name, perhaps with the report following on the same line? */
  const nameLine = (t: string): { ref: Ref; rest: string } | null => {
    let s = t;
    const lab = s.match(/^(?:pupil|student|child|full)?\s*(?:name)?\s*[:–-]\s*/i);
    const labelled = !!lab && /^(pupil|student|child|full|name)/i.test(s);
    if (labelled) s = s.slice(lab![0].length);
    const tries: [string, string][] = [];
    const sep = s.match(/^(.{3,50}?)\s*(?::|\s[–—-]\s)\s*(.*)$/);
    if (sep) tries.push([sep[1], sep[2]]);
    if (s.length <= 60) tries.push([s, '']);
    for (const [head, rest] of tries) {
      const h = tidyName(head);
      const p = known(h);
      if (p) return { ref: refOf(p), rest };
    }
    for (const [head, rest] of tries) {
      if (/[.!?]$/.test(head)) continue;
      const r = fresh(tidyName(head), labelled);
      if (r) return { ref: r, rest };
    }
    return null;
  };

  const plain = (x: string) => ` ${low(x).replace(/[^a-z]+/g, ' ').trim()} `;
  const hinted = hint ? pupils.find((p) => [p.preferred, p.forename].some((f) => f && plain(hint).includes(plain(`${f} ${p.surname}`)))) : undefined;

  // Tables of names and notes with no heading row: "Surname | Forename | Notes" or "Name | Report".
  type Flat = Line & { order?: Order; table?: boolean };
  const cellRows = lines.filter((l) => l.cells);
  const named = cellRows.map((l) => {
    const c = l.cells!.filter(Boolean);
    if (c.length < 2 || c.length > 3) return null;
    const text = c[c.length - 1];
    const heads = c.slice(0, -1);
    if (text.length < 40 || !heads.every((h) => nameish(h) || known(h))) return null;
    return heads.length === 2 && heads.some((h) => h.split(/\s+/).length > 2) ? null : { heads, text };
  });
  const nameRows = named.filter((r) => r).length;
  const nameTable = nameRows >= 2 && nameRows >= 0.6 * cellRows.length;
  // Which of two name columns holds the first name: the one the notes use, then the one on the list of forenames.
  const score = [0, 0];
  for (const r of named) if (r && r.heads.length === 2) r.heads.forEach((h, j) => (score[j] += (mentions(h, r.text) ? 2 : 0) + (isForename(h) ? 1 : 0)));
  const firstCol = score[0] > score[1] ? 0 : 1;

  // Table rows: "Label | value" becomes a labelled line; other rows are read cell by cell.
  const flat: Flat[] = [];
  let row = 0;
  for (const l of lines) {
    if (!l.cells) {
      flat.push(l);
      continue;
    }
    const r = named[row++];
    if (nameTable && r) {
      if (r.heads.length === 2) flat.push({ text: `${r.heads[firstCol]} ${r.heads[1 - firstCol]}`, heading: true, order: 'fs', table: true });
      else flat.push({ text: r.heads[0], heading: true, table: true });
      flat.push({ text: r.text });
      continue;
    }
    const c = l.cells.filter(Boolean);
    if (c.length === 2 && c[0].length <= 30 && !/[.!?]$/.test(c[0])) flat.push({ text: `${c[0].replace(/\s*:$/, '')}: ${c[1]}` });
    else for (const x of c) flat.push({ text: x });
  }

  // Name headings by the shape of the page: a short line of capitalised words, then a paragraph of report.
  // A run of them is taken as a whole once most look like names, so unusual names are not missed.
  const LABEL_VALUE = /^[A-Za-z][A-Za-z '’/&]{1,28}:\s*\S.{0,13}$/;
  const cands: { i: number; name: string; next: string }[] = [];
  flat.forEach((l, i) => {
    const name = nameish(l.text) || (known(tidyName(l.text)) ? tidyName(l.text) : '');
    if (!name) return;
    let j = i + 1;
    while (j < flat.length && LABEL_VALUE.test(flat[j].text)) j++;
    if (flat[j] && (l.table || flat[j].text.length >= 100)) cands.push({ i, name, next: flat[j].text });
  });
  const evidenced = (c: (typeof cands)[number]) =>
    !!known(c.name) || c.name.split(/[\s,]+/).some((w) => isForename(w) || mentions(w, c.next) || byFirst.has(w.toLowerCase()));
  const accepted =
    cands.length >= 2 && cands.filter(evidenced).length >= cands.length / 2
      ? cands
      : cands.filter((c) => flat[c.i].table || (flat[c.i].heading && evidenced(c)));
  // Surname first or forename first: the report text says which word is the name it uses.
  let fs = 0;
  let sf = 0;
  for (const c of accepted) {
    const w = c.name.split(/\s+/);
    const p = known(c.name);
    if (flat[c.i].order || c.name.includes(',') || w.length < 2) continue;
    if (p) {
      if ([p.forename, p.preferred].some((f) => f && low(c.name).startsWith(low(f)))) fs++;
      else sf++;
      continue;
    }
    const pull = (x: string) => (mentions(x, c.next) ? 2 : 0) + (isForename(x) ? 1 : 0);
    const d = pull(w[0]) - pull(w[w.length - 1]);
    if (d > 0) fs++;
    else if (d < 0) sf++;
  }
  const order: Order = sf > fs ? 'sf' : 'fs';
  pool = poolFor(accepted.filter((c) => !c.name.includes(' ')).map((c) => c.name));
  trustFirst = trust(accepted.filter((c) => !known(c.name)).map((c) => partsOf(c.name, flat[c.i].order ?? order).forename));
  const at = new Map(accepted.map((c) => [c.i, c]));
  const fromHeading = (i: number, s: string): { ref: Ref; unsure: string } => {
    const p = known(s);
    if (p) return { ref: refOf(p), unsure: '' };
    const n = partsOf(s, flat[i].order ?? order);
    if (!n.surname) return byFirstName(n.forename);
    // Someone added earlier from a document that gave only their first name.
    const bare = (byFirst.get(n.forename.toLowerCase()) ?? []).filter((p) => !p.surname);
    if (trustFirst && bare.length === 1) return { ref: { ...refOf(bare[0]), name: `${n.forename} ${n.surname}`, surname: n.surname }, unsure: 'Matched by first name' };
    return { ref: { name: `${n.forename} ${n.surname}`, pupilId: '', ...n }, unsure: '' };
  };

  const out: Segment[] = [];
  const loose: { text: string; kind: Kind | ''; subject: string; author: string }[] = [];
  let cycle = '';
  let pupil: Ref | null = null;
  let seg: Segment | null = null;
  let seenPupil = false;
  let subjectFirst = false;
  let doc: { kind: Kind | ''; subject: string; author: string } = { kind: '', subject: '', author: '' };
  const make = (kind: Kind | '', subject: string, author: string, skip = false): Segment => ({
    name: pupil?.name ?? '', pupilId: pupil?.pupilId ?? '', forename: pupil?.forename ?? '', surname: pupil?.surname ?? '', preferred: '',
    kind, subject, author, text: '', grades: {}, unsure: '', skip,
  });
  const push = () => {
    if (seg && (seg.text.trim() || Object.keys(seg.grades).length)) out.push(seg);
    seg = null;
  };
  const need = () => (seg ??= make(doc.kind, doc.subject, doc.author));
  const addText = (t: string) => {
    if (!t) return;
    if (!seg && !pupil) return void loose.push({ text: t, ...doc });
    const s = need();
    s.text += (s.text ? '\n\n' : '') + t;
  };
  const enter = (s: NonNullable<ReturnType<typeof section>>) => {
    if (!seenPupil) subjectFirst = true;
    push();
    if (subjectFirst) {
      doc = { kind: s.kind, subject: s.subject, author: s.author };
      pupil = null;
    } else seg = make(s.kind, s.subject, s.author, s.skip);
  };

  flat.forEach((line, i) => {
    const t = line.text.trim();
    if (!t || LABEL_ONLY.test(t)) return;
    if (!cycle && t.length < 120) {
      const m = t.match(TERM_RE);
      if (m) cycle = `${cap(m[1])} ${m[2].replace(/\s+/g, '')}`;
    }
    const head = at.get(i);
    if (head) {
      push();
      const h = fromHeading(i, head.name);
      pupil = h.ref;
      seenPupil = true;
      seg = make(doc.kind, doc.subject, doc.author);
      seg.unsure = h.unsure;
      return;
    }
    const n = nameLine(t);
    if (n) {
      push();
      pupil = n.ref;
      seenPupil = true;
      const s = n.rest ? section(n.rest) : null;
      seg = s ? make(s.kind, s.subject, s.author) : make(doc.kind, doc.subject, doc.author);
      if (!s && n.rest.length >= 25) seg.text = n.rest;
      return;
    }
    const s = section(t);
    if (s) return void enter(s);
    const m = t.match(/^([A-Za-z][A-Za-z '’/&]{1,28}?)\s*:\s*(.*)$/);
    if (m) {
      const label = m[1].toLowerCase();
      const value = m[2].trim();
      if (label === 'subject' && value && value.length <= 50)
        return void enter(section(value) ?? { kind: 'subject', subject: value, author: '', skip: false });
      if (/^(teacher|written by|author|staff|set teacher|subject teacher|tutor|form tutor|house\s?master|house\s?mistress)$/.test(label) && value.length <= 40) {
        if (seg) seg.author = value;
        else doc = { ...doc, author: value };
        return;
      }
      if (/^(term|cycle|report cycle|reporting period)$/.test(label)) {
        if (value) cycle = value;
        return;
      }
      if (/^(class|set|form|year|year group|house|date|dob|date of birth|school id|id|candidate number|attendance|absences|lates)$/.test(label)) return;
      if (/^(comments?|report|remarks|teacher comments?|teacher's comments?|tutor comments?|general comments?)$/.test(label)) return void addText(value);
      if (value && value.length <= 14 && (seg || pupil)) {
        need().grades[m[1].trim()] = value;
        return;
      }
    }
    addText(t);
  });
  push();

  // The document names one pupil in its file name and nowhere else.
  if (hinted) for (const s of out) if (!s.name) Object.assign(s, refOf(hinted));

  // Paragraphs with no name above them. Where most open with a name ("Imogen has…") that name is the pupil;
  // otherwise go by the first pupil on file each one mentions.
  const long = loose.filter((l) => l.text.length >= 60);
  const opens = long.map((l) => openingName(l.text)).filter(Boolean);
  const byOpening = long.length >= 2 && opens.length >= 0.6 * long.length;
  if (byOpening && !pool) pool = poolFor(opens);
  if (byOpening) trustFirst = trust(opens);
  let last: Segment | null = null;
  for (const l of loose) {
    if (l.text.length < 60) {
      last = null;
      continue;
    }
    const found: { at: number; p: Pupil; shared: boolean; surnamed: boolean }[] = [];
    for (const [f, ps] of firsts) {
      const m = new RegExp(`\\b${esc(f)}\\b`).exec(l.text);
      if (!m) continue;
      const bySurname = ps.find((p) => p.surname && new RegExp(`\\b${esc(p.surname)}\\b`, 'i').test(l.text));
      found.push({ at: m.index, p: bySurname ?? ps[0], shared: ps.length > 1 && !bySurname, surnamed: !!bySurname });
    }
    found.sort((a, b) => a.at - b.at);
    const opening = byOpening ? openingName(l.text) : '';
    if (opening) {
      const surnamed = found.find((f) => f.surnamed && [f.p.forename, f.p.preferred].includes(opening));
      const { ref, unsure } = surnamed ? { ref: refOf(surnamed.p), unsure: '' } : byFirstName(opening);
      const others = found.some((f) => f.p.id !== ref.pupilId);
      last = {
        ...ref, preferred: '', kind: l.kind, subject: l.subject, author: l.author, text: l.text, grades: {}, skip: false,
        unsure: ref.pupilId && others ? 'Mentions more than one pupil' : ref.pupilId && !unsure.startsWith('Matched') ? 'Matched by the name in the text' : unsure,
      };
      out.push(last);
      continue;
    }
    // A paragraph about "he" or "she" in a document of named paragraphs carries on the one before.
    if (byOpening && last && !found.length && /^(He|She|They|His|Her|Their)\b/.test(l.text)) {
      last.text += '\n\n' + l.text;
      continue;
    }
    const hit = found[0];
    if (!hit && hinted && last && last.kind === l.kind && last.subject === l.subject) {
      last.text += '\n\n' + l.text; // a second paragraph of the same report
      continue;
    }
    const ref: Ref = hit ? refOf(hit.p) : hinted ? refOf(hinted) : { name: '', pupilId: '', forename: '', surname: '' };
    if (last && hit && last.pupilId === ref.pupilId && last.kind === l.kind && last.subject === l.subject) {
      last.text += '\n\n' + l.text;
      continue;
    }
    const others = new Set(found.map((f) => f.p.id)).size > 1;
    last = {
      ...ref, preferred: '', kind: l.kind, subject: l.subject, author: l.author, text: l.text, grades: {}, skip: false,
      unsure: !ref.pupilId ? 'No pupil recognised' : hit?.shared ? 'Two pupils share this name' : others ? 'Mentions more than one pupil' : hit ? 'Matched by the name in the text' : '',
    };
    out.push(last);
  }
  for (const s of out) {
    if (!s.pupilId && s.forename) s.preferred = usedName(s.forename, s.surname, s.text);
    if (!s.unsure && !s.name) s.unsure = 'No pupil recognised';
    else if (!s.unsure && !s.pupilId) s.unsure = 'Not a pupil on file';
  }
  return { segments: out, cycle: cycle || cycleFromName(hint), subject: guessSubject(out) };
}
