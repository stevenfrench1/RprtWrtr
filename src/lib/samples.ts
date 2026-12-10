// Past reports dropped in as examples of how the teacher writes.
// Nothing is asked of the teacher: each report is read, its pupil's first name
// found so it can be swapped out of prompts, and it is stored as it is.
import type { Kind, Sample } from '../types';
import type { Line } from './docs';
import { isForename } from './names';
import { cycleFromName, near, segment, SUBJECTS } from './segment';
import { neutraliseNames } from './voice';

export type SampleDraft = Omit<Sample, 'id' | 'batch' | 'addedAt'>;

// Capitalised words that start sentences or name things, but never a pupil.
const NOT_NAMES = new Set(
  `i i'm i've i'd he she they his her hers their him them it its we our you your my me this that these those there here
  the a an and but or so yet if as at in on of to for from by with without within into onto upon about after before
  during despite throughout although though whilst while when where whereas what which who whom whose how why once
  since until unless because overall however additionally also furthermore moreover finally firstly secondly lastly
  indeed nonetheless nevertheless meanwhile currently now still already both all each every some most many much more
  less well very quite rather consistently generally clearly certainly sadly happily pleasingly encouragingly
  well-mannered hard-working hardworking committed quiet keen polite capable bright able
  a-level a-levels as-level gcse gcses igcse ib ao ks3 ks4 sats literature language mathematics english latin greek
  michaelmas lent trinity summer autumn spring winter easter christmas advent hilary term half-term holiday holidays
  january february march april may june july august september october november december
  monday tuesday wednesday thursday friday saturday sunday year form set class house school department
  mr mrs ms miss mx dr sir madam prof rev`.split(/\s+/),
);
for (const s of SUBJECTS) for (const w of s.toLowerCase().split(' ')) NOT_NAMES.add(w);

/** The pupil a report is about, from the capitalised words in it: '' if no likely name. */
export function findName(text: string): string {
  const score = new Map<string, number>();
  const re = /\p{Lu}[\p{L}'’-]*/gu;
  let m: RegExpExecArray | null;
  let first = true;
  while ((m = re.exec(text))) {
    const word = m[0].replace(/['’]s?$/, '').replace(/-$/, '');
    const before = text.slice(0, m.index).replace(/["'‘“(\s]+$/, '');
    const startsSentence = !before || /[.!?:;–—-]$/.test(before);
    const isFirst = first;
    first = false;
    if (word.length < 2 || word === word.toUpperCase() || /\d/.test(text[m.index + m[0].length] ?? '')) continue;
    if (NOT_NAMES.has(word.toLowerCase())) continue;
    // A capital in the middle of a sentence is a proper noun; a known forename is a strong hint.
    const points = 1 + (startsSentence ? 0 : 2) + (isForename(word) ? 2 : 0) + (isFirst ? 1 : 0);
    score.set(word, (score.get(word) ?? 0) + points);
  }
  let best = '';
  let top = 1;
  for (const [w, s] of score) if (s > top) [best, top] = [w, s];
  return best;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const TERM_MONTH: Record<string, string> = {
  michaelmas: '12', autumn: '12', advent: '12', christmas: '12', winter: '12',
  lent: '03', spring: '03', easter: '03', hilary: '03', summer: '07', trinity: '07',
};

/** The month or term and year a name gives, as an ISO date ('' if it gives none). */
function dateIn(name: string) {
  const md = name.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*'?((?:20)?\d{2})\b/i);
  const term = name.match(/\b(michaelmas|autumn|advent|christmas|winter|lent|spring|easter|hilary|summer|trinity)\b[^\d]{0,12}((?:20)?\d{2})\b/i);
  const year = (y: string) => (y.length === 2 ? `20${y}` : y);
  if (md) return `${year(md[2])}-${String(MONTHS.indexOf(md[1].toLowerCase()) + 1).padStart(2, '0')}-01`;
  if (term) return `${year(term[2])}-${TERM_MONTH[term[1].toLowerCase()]}-01`;
  return '';
}

const bareName = (file: string) => file.replace(/\.[a-z0-9]+$/i, '').replace(/[_+]+/g, ' ').replace(/\s+/g, ' ').trim();

/** The month or term a file name dates itself to ("Y9 Dec-2425 Notes" is December 2024), or '' if it gives none or only a year. */
export const termOf = (file: string) => dateIn(bareName(file)) || dateIn(cycleFromName(file));

/** What a file name says about the reports in it: "L6th Short Reports Dec 2023 - SF" and the like. */
export function fromFileName(file: string) {
  const name = bareName(file);
  const level =
    name.match(/\b(\d(?:st|nd|rd|th)\s+(?:Form|Year)|[LU]\s?(?:6(?:th)?|VI)|(?:Lower|Upper)\s+Sixth|Sixth\s+Form|Year\s*\d{1,2}|Yr\s*\d{1,2}|Shell|Remove|Prep)\b/i)?.[1] ?? '';
  // An academic year written as one ("Dec-2324", "June2324") is read for the half of the year the month falls in.
  let date = termOf(file);
  if (!date) {
    const y = name.match(/\b(20\d{2})\b/);
    if (y) date = `${y[1]}-06-01`;
  }
  const kind: Kind | '' = /\btutor\b/i.test(name) ? 'tutor' : /\b(house|hsm)\b/i.test(name) ? 'house' : '';
  const lower = ` ${name.toLowerCase()} `;
  const subject = SUBJECTS.find((s) => s.length > 3 && lower.includes(` ${s.toLowerCase()} `)) ?? '';
  return { name, level, date, kind, subject };
}

/** The subject most of the reports mention, if one clearly stands out. */
export function mainSubject(texts: string[]): string {
  let best = '';
  let most = 0;
  for (const s of SUBJECTS) {
    if (s.length < 3 || s === s.toUpperCase()) continue;
    const re = new RegExp(`\\b${s}\\b`);
    const n = texts.filter((t) => re.test(t)).length;
    // Prefer the longer name when two tie ("English Literature" over "English").
    if (n > most || (n === most && n > 0 && s.length > best.length && s.startsWith(best))) [best, most] = [s, n];
  }
  return most >= Math.max(1, texts.length * 0.25) ? best : '';
}

const words = (t: string) => (t.trim().match(/\S+/g) ?? []).length;
/** Long enough, and sentence-like enough, to be a report rather than a heading or a label. */
const isProse = (t: string) => words(t) >= 15 && /[a-z]/.test(t) && /[.!?]["'’”)]?$|[.!?]\s/.test(t);

export type Reading = { samples: SampleDraft[] } | { mixed: string[] };

/**
 * One sample per report in a document of the teacher's own reports.
 * A document with reports by several teachers (a full report from iSAMS, say) is not
 * the teacher's voice: then only reports under their own name are kept, and if there
 * are none the caller should treat it as an import instead.
 */
export function readSamples(lines: Line[], fileName: string, teacherName = ''): Reading {
  const file = fromFileName(fileName);
  // No pupils given: the point is how the reports are written, not whom they are about.
  const { segments, cycle } = segment(lines, [], '');
  const authors = [...new Set(segments.map((s) => s.author.trim()).filter(Boolean))];
  let use = segments.filter((s) => !s.skip && isProse(s.text));
  if (authors.length > 1) {
    const me = teacherName.trim().toLowerCase().split(/\s+/).pop() ?? '';
    const mine = me.length > 1 ? use.filter((s) => s.author.toLowerCase().includes(me)) : [];
    if (!mine.length) return { mixed: authors };
    use = mine;
  }
  const date = file.date || (cycle ? fromFileName(cycle).date : '');
  const subject = file.subject || mainSubject(use.map((s) => s.text));
  const out: SampleDraft[] = [];
  let prevLoose: SampleDraft | null = null;
  for (const s of use) {
    const text = s.text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    const name = s.forename || findName(text);
    const loose = !s.name; // a paragraph with no name heading above it
    // In a document with no headings, a paragraph that names nobody new carries on the report before it.
    if (loose && prevLoose && (!name || name === prevLoose.name)) {
      prevLoose.text += `\n\n${text}`;
      continue;
    }
    // The name the report calls the pupil by, where the heading gives another (Freddie under Frederick).
    const alias = s.preferred && s.preferred !== name ? s.preferred : '';
    const draft: SampleDraft = {
      source: file.name, text, name, ...(alias ? { alias } : {}),
      kind: s.kind || file.kind || 'subject',
      subject: (s.kind || file.kind || 'subject') === 'subject' ? s.subject || subject : '',
      level: file.level, date,
    };
    out.push(draft);
    prevLoose = loose ? draft : null;
  }
  return { samples: out };
}

/**
 * One entry per pupil in a file of the teacher's notes ("Y9 Dec2425 Notes"). They are not writing to imitate:
 * they are kept to go beside the reports written from them, so a draft can learn how notes become a report.
 */
export function readNotes(lines: Line[], fileName: string): SampleDraft[] {
  const file = fromFileName(fileName);
  const { segments } = segment(lines, [], '');
  const out: SampleDraft[] = [];
  for (const s of segments) {
    const text = s.text.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
    // Notes on nobody in particular cannot be paired with a report.
    if (s.skip || !s.forename || !text) continue;
    const kind = s.kind || file.kind || 'subject';
    const alias = s.preferred && s.preferred !== s.forename ? { alias: s.preferred } : {};
    out.push({ source: file.name, text, name: s.forename, ...alias, kind, subject: kind === 'subject' ? s.subject || file.subject : '', level: file.level, date: file.date, role: 'notes' });
  }
  return out;
}

/**
 * Swap the pupil's names for {{NAME}}, and any other form of them the text uses (Kit under Christopher, a misspelling):
 * a capitalised word sharing the start of a name, where it is a known first name or a capital mid-sentence, so that
 * "Hopefully" or "Marking" opening a sentence is left alone. The names of other pupils in the same file (`others`)
 * become {{OTHER}}: none of them is on file, so nothing else would hide them.
 */
export function deName(text: string, own: (string | undefined)[], others: string[] = []): string {
  const ns = own.filter((n): n is string => !!n && n.length > 1).map((n) => n.toLowerCase());
  if (!ns.length && !others.length) return text;
  const elsewhere = new Set(others.map((n) => n.toLowerCase()).filter((n) => n.length > 2 && !NOT_NAMES.has(n) && !ns.some((x) => near(x, n))));
  return neutraliseNames(text, ...ns.length ? own : []).replace(/\p{Lu}[\p{L}-]*/gu, (w, at: number, all: string) => {
    const lw = w.toLowerCase().replace(/-$/, '');
    if (w.length < 3) return w;
    const mine = ns.some((n) => n !== lw && near(lw, n));
    if (!mine && !elsewhere.has(lw)) return w;
    const before = all.slice(0, at).replace(/["'‘“(\s]+$/, '');
    const startsSentence = !before || /[.!?]["'’”)]*$/.test(before);
    if (!isForename(w) && startsSentence) return w;
    return mine ? '{{NAME}}' : '{{OTHER}}';
  });
}

/** Every name used for the pupils in each file and the notes that go with it, so one pupil's name can be hidden in another's report. */
export function namesByFile(samples: Sample[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const s of samples) {
    const k = pairKey(s.source);
    out.set(k, [...(out.get(k) ?? []), ...[s.name, s.alias ?? ''].filter(Boolean)]);
  }
  return out;
}

/** What a reports file and its notes file have in common: "Y9 Dec2425" for "Y9 Dec2425 Notes" and "Y9 Dec2425 Reports". */
export const pairKey = (source: string) =>
  source.toLowerCase().replace(/(^|[^\p{L}])(notes?|jottings|reports?|comments?)(?![\p{L}])/gu, '$1 ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const lower = (s: string) => s.toLowerCase();
/** The same first name, or one the short form of the other (Theo, Theodore). */
const sameName = (a: string, b: string) => {
  const [x, y] = [lower(a), lower(b)];
  return x === y || (Math.min(x.length, y.length) >= 3 && (x.startsWith(y) || y.startsWith(x)));
};

/**
 * For each past report that has notes on file, the notes it was written from, de-named, a line each.
 * A report is paired with the notes of the same name in the notes file that goes with its own file; where two
 * pupils in either file could be the one, it is left unpaired rather than risk another pupil's notes.
 */
export function pairNotes(samples: Sample[]): Map<string, { from: string; lines: string[] }> {
  const out = new Map<string, { from: string; lines: string[] }>();
  const notes = new Map<string, Sample[]>();
  for (const s of samples) if (s.role === 'notes') notes.set(pairKey(s.source), [...(notes.get(pairKey(s.source)) ?? []), s]);
  if (!notes.size) return out;
  const reports = new Map<string, Sample[]>();
  for (const s of samples) if (s.role !== 'notes' && s.name && notes.has(pairKey(s.source))) reports.set(pairKey(s.source), [...(reports.get(pairKey(s.source)) ?? []), s]);
  // Every name each side goes by: the heading's, and the one the text uses.
  const names = (s: Sample) => [s.name, s.alias ?? ''].filter(Boolean);
  const any = (a: Sample, b: Sample, same: (x: string, y: string) => boolean) => names(a).some((x) => names(b).some((y) => same(x, y)));
  const equal = (x: string, y: string) => lower(x) === lower(y);
  const everyone = namesByFile(samples);
  for (const [key, rs] of reports) {
    const ns = notes.get(key)!;
    for (const r of rs) {
      const exact = ns.filter((n) => any(n, r, equal));
      const hits = exact.length ? exact : ns.filter((n) => any(n, r, sameName));
      if (hits.length !== 1) continue;
      const n = hits[0];
      const rival = rs.some((x) => x !== r && any(x, n, exact.length ? equal : sameName));
      if (rival) continue;
      const lines = n.text
        .split(/\n+/)
        .map((l) => deName(l.trim(), [...names(n), ...names(r)], everyone.get(key)))
        .filter(Boolean);
      out.set(r.id, { from: n.id, lines });
    }
  }
  return out;
}

/** Reports pasted or kept as plain text: one per paragraph (blank lines between them, or one per line). */
export function textLines(text: string): Line[] {
  const t = text.replace(/\r\n?/g, '\n').trim();
  const blocks = /\n\s*\n/.test(t) ? t.split(/\n\s*\n/).map((b) => b.replace(/\s*\n\s*/g, ' ')) : t.split('\n');
  return blocks.map((b) => ({ text: b.replace(/\s+/g, ' ').trim() })).filter((l) => l.text);
}

/** Is a .txt file prose (reports) rather than rows of data? */
export const looksLikeProse = (text: string) => {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return false;
  const tabbed = lines.filter((l) => l.includes('\t')).length;
  return tabbed < lines.length * 0.3 && lines.some((l) => isProse(l));
};

export const sampleKey = (t: string) => t.toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}']+/gu, ' ').trim();
