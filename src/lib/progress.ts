import type { GradeScale, Report } from '../types';
import { lastTarget } from './checks';
import { SCALE } from './grades';

/*
 * Progress between reports: which earlier report a new one follows on from,
 * the target it set, and which way each grade has moved since.
 */

// Schools abbreviate subjects differently from one export to the next; these
// are the common ones, so that "Maths" this term finds "Mathematics" last term.
const ALIASES: [RegExp, string][] = [
  [/^(maths?|mathematics)$/, 'mathematics'],
  [/^(further maths?|further mathematics)$/, 'further mathematics'],
  [/^(eng|english|english language|english lang)$/, 'english'],
  [/^(eng lit|english lit|english literature)$/, 'english literature'],
  [/^(re|rs|tpr|religious studies|religious education|theology|divinity|theology and philosophy|philosophy and theology|theology philosophy and religion)$/, 'religious studies'],
  [/^(pe|physical education)$/, 'physical education'],
  [/^(dt|d and t|design technology|design and technology)$/, 'design technology'],
  [/^(ict|computing|computer science|cs)$/, 'computing'],
  [/^(bio|biol|biology)$/, 'biology'],
  [/^(chem|chemistry)$/, 'chemistry'],
  [/^(phys|physics)$/, 'physics'],
  [/^(geog|geo|geography)$/, 'geography'],
  [/^(hist|history)$/, 'history'],
  [/^(econ|economics)$/, 'economics'],
  [/^(psych|psychology)$/, 'psychology'],
  [/^(lat|latin)$/, 'latin'],
  [/^(fr|fre|french)$/, 'french'],
  [/^(ger|german)$/, 'german'],
  [/^(sp|spa|spanish)$/, 'spanish'],
];

const keys = new Map<string, string>();

/** A subject name reduced to one form for matching across cycles. */
export function subjectKey(subject: string): string {
  let k = keys.get(subject);
  if (k !== undefined) return k;
  k = subject
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  for (const [re, to] of ALIASES) if (re.test(k)) { k = to; break; }
  keys.set(subject, k);
  return k;
}

export const sameSubject = (a: string, b: string) => subjectKey(a) === subjectKey(b);

/** The target a report sets: the teacher's own wording if they have set it, otherwise the last sentence that reads as one. */
export const targetOf = (r: Pick<Report, 'text' | 'target'>): string => (r.target ?? lastTarget(r.text)).trim();

export const hasGrades = (r: Pick<Report, 'grades'>) => Object.values(r.grades).some((v) => v?.trim());

// ---- Grades ----------------------------------------------------------------

export type Dir = 'up' | 'down' | 'same' | 'changed';

export interface GradeChange {
  key: string;
  now: string;
  before: string;
  dir: Dir;
}

const LETTERS = ['U', 'G', 'F', 'E', 'D', 'C', 'B', 'A', 'A*', 'A**'];
const WORDS: [RegExp, number][] = [
  [/^(outstanding|exceptional|excellent)$/, 5],
  [/^very good$/, 4],
  [/^(good|strong)$/, 3],
  [/^(satisfactory|sound|fair|adequate|secure|expected|meeting|on track)$/, 2],
  [/^(inconsistent|variable|developing|working towards|approaching)$/, 1],
  [/^(poor|weak|unsatisfactory|cause for concern|concern|below|well below)$/, 0],
  [/^(exceeding|above|beyond)$/, 3],
  [/^distinction\*?$/, 3],
  [/^merit$/, 2],
  [/^pass$/, 1],
  [/^fail$/, 0],
];
const NUMBER = /^-?\d+(?:\.\d+)?[+-]?$/;

/** True for a plain number, whose direction depends on the school's scale. */
export const isNumberGrade = (v: string) => NUMBER.test(v.trim());

/**
 * A grade as a number where higher is better, or null when it cannot be ranked:
 * letters, common descriptors, percentages and marks out of a total rank on
 * their own; a plain number needs to know which way the heading runs.
 */
export function gradeRank(value: string, scale?: GradeScale): number | null {
  const v = value.trim();
  if (!v) return null;
  const letter = v.toUpperCase().match(/^(A\*\*|A\*|[A-GU])([+-])?$/);
  if (letter) return LETTERS.indexOf(letter[1]) + (letter[2] === '+' ? 0.3 : letter[2] === '-' ? -0.3 : 0);
  const pct = v.match(/^(\d+(?:\.\d+)?)\s*%$/);
  if (pct) return Number(pct[1]);
  const frac = v.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (frac && Number(frac[2]) > 0) return (Number(frac[1]) / Number(frac[2])) * 100;
  if (NUMBER.test(v)) {
    if (!scale) return null;
    const n = parseFloat(v) + (v.endsWith('+') ? 0.3 : v.endsWith('-') && v.length > 1 ? -0.3 : 0);
    return scale === 'higher' ? n : -n;
  }
  const word = v.toLowerCase().replace(/\s+/g, ' ');
  for (const [re, n] of WORDS) if (re.test(word)) return n;
  return null;
}

export const scaleFor = (scales: Record<string, GradeScale> | undefined, key: string) => scales?.[key.trim().toLowerCase()];

export function compareGrade(now: string, before: string, scale?: GradeScale): Dir {
  if (now.trim().toLowerCase() === before.trim().toLowerCase()) return 'same';
  const a = gradeRank(now, scale);
  const b = gradeRank(before, scale);
  if (a === null || b === null) return 'changed';
  return a > b ? 'up' : a < b ? 'down' : 'same';
}

/** Each grade given both times, and which way it moved. */
export function gradeChanges(
  now: Record<string, string>,
  before: Record<string, string>,
  scales?: Record<string, GradeScale>,
): GradeChange[] {
  const prior = new Map(Object.entries(before).map(([k, v]) => [k.trim().toLowerCase(), v]));
  const out: GradeChange[] = [];
  for (const [key, v] of Object.entries(now)) {
    const b = prior.get(key.trim().toLowerCase());
    if (!v?.trim() || !b?.trim()) continue;
    out.push({ key, now: v.trim(), before: b.trim(), dir: compareGrade(v, b, scaleFor(scales, key)) });
  }
  return out;
}

/** One change, worded for the drafting prompt: "Attainment 2, up from 3". */
export const changeWords = (c: GradeChange) =>
  `${c.key} ${c.now}, ${c.dir === 'up' ? 'up from' : c.dir === 'down' ? 'down from' : c.dir === 'same' ? 'unchanged from' : 'was'} ${c.before}`;

/** Grades with the change since last time, worded for the drafting prompt. */
export function describeGrades(now: Record<string, string>, before: Record<string, string> = {}, scales?: Record<string, GradeScale>): string {
  const changes = new Map(gradeChanges(now, before, scales).map((c) => [c.key, c]));
  return Object.entries(now)
    .filter(([, v]) => v?.trim())
    .map(([k, v]) => {
      const c = changes.get(k);
      const was =
        !c ? '' :
        c.dir === 'up' ? ` (up from ${c.before})` :
        c.dir === 'down' ? ` (down from ${c.before})` :
        c.dir === 'same' ? ' (unchanged)' :
        ` (was ${c.before})`;
      return `${k}: ${v.trim()}${was}`;
    })
    .join('; ');
}

/** Every heading given as a plain number somewhere, with whether all its numbers sit on the school's 1 to 5 scale. */
function numbered(reports: Pick<Report, 'grades'>[]) {
  const seen = new Map<string, { name: string; onScale: boolean }>();
  for (const r of reports)
    for (const [k, v] of Object.entries(r.grades)) {
      if (!v?.trim() || !isNumberGrade(v)) continue;
      const id = k.trim().toLowerCase();
      const n = Number(v.trim());
      const s = seen.get(id) ?? { name: k.trim(), onScale: true };
      s.onScale &&= Number.isInteger(n) && n >= SCALE.best && n <= SCALE.worst;
      seen.set(id, s);
    }
  return seen;
}

/** Headings graded in plain numbers somewhere, so the app needs to know which way they run. */
export function numberHeadings(reports: Pick<Report, 'grades'>[]): string[] {
  return [...numbered(reports).values()].map((s) => s.name).sort((a, b) => a.localeCompare(b));
}

/**
 * Which way each numbered heading runs: as the teacher set it, or else, where every number
 * under it lies between 1 and 5, the school's own way, 1 best. Headings with other numbers
 * (GCSE 9 to 1, marks) are left unset rather than read the wrong way round.
 */
export function scalesWithDefaults(reports: Pick<Report, 'grades'>[], set: Record<string, GradeScale>): Record<string, GradeScale> {
  const out: Record<string, GradeScale> = {};
  for (const [id, s] of numbered(reports)) if (s.onScale) out[id] = 'lower';
  return { ...out, ...set };
}

/** How a heading runs, in words for the drafting prompt. */
export const scaleWords = (key: string, scale: GradeScale) =>
  scale === 'lower' ? `${key}: a lower number is better, so 1 is the best` : `${key}: a higher number is better`;
