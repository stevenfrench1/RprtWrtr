import type { Pupil } from '../types';
import { isAttainment as attainmentHeading } from './descriptors';

/**
 * One subject's entry on a pupil's iSAMS grade summary, as copied from the browser:
 *
 *   Report Type ART (3W/AR)
 *   By: MooreL
 *   03 Dec '26 [17:50]
 *   Preparation: 2
 *   Participation: 3
 *   Behaviour: 3
 *   Attainment Grade: 3
 *
 * Grades run from 1 (best) to 5 (weakest).
 */
export interface SheetRow {
  subject: string;
  set: string;
  author: string;
  date: string;
  grades: Record<string, string>;
}

export const SCALE = { best: 1, worst: 5 };

const ACRONYMS = new Set(['PSHE', 'PSHCE', 'PSHEE', 'RSE', 'PSE', 'RS', 'RE', 'RP', 'PE', 'DT', 'D&T', 'ICT', 'IT', 'CS', 'EPQ', 'IB', 'GCSE', 'IGCSE', 'BTEC', 'STEM', 'EAL', 'SEN', 'CCF', 'ESL', 'EFL', 'PPE']);
const SMALL = new Set(['and', 'of', 'the', 'for', 'in', 'with', 'to']);

/** "CLASSICAL CIVILISATION" -> "Classical Civilisation"; "PSHE" stays as it is. */
export function tidySubject(raw: string): string {
  const s = raw.replace(/\s+/g, ' ').trim();
  if (s !== s.toUpperCase()) return s;
  return s
    .split(' ')
    .map((w, i) => {
      if (ACRONYMS.has(w)) return w;
      const l = w.toLowerCase();
      if (i > 0 && SMALL.has(l)) return l;
      return l.replace(/(^|[-'’(])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());
    })
    .join(' ');
}

/** "Preparation for Learning" and "Preparation" are one column; so are "Attainment Grade" and "Attainment". */
export function gradeKey(label: string): string {
  const s = label
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s+(?:for|in|to|towards)\s+learning$/i, '')
    .replace(/\s+grade$/i, '');
  if (!s) return label.trim();
  if (s === s.toUpperCase() && s.length <= 5) return s;
  return s[0].toUpperCase() + s.slice(1).toLowerCase();
}

const HEAD = /^report\s*type\s*:?\s*(.+?)\s*(?:\(([^()]*)\))?$/i;
const HEAD_ALONE = /^report\s*type\s*:?$/i;
const BARE = /^([A-Z][A-Z0-9 &'’,./-]*?)\s*\(([^()]+)\)$/;
const SUBJECT_SET = /^(.+?)\s*(?:\(([^()]*)\))?$/;
const BY = /^(?:by|teacher|author|written by)\s*:\s*(.+)$/i;
const WHO = /^(?:by|teacher|author|written by)$/i;
const DATE = /^\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?,?\s+'?\d{2,4}\b/;
const LABEL = "[A-Za-z][A-Za-z &'’/()-]{0,40}?";
const GRADE = new RegExp(`^(${LABEL})\\s*:\\s*(\\S{1,6})$`);
const LABEL_ONLY = new RegExp(`^(${LABEL})\\s*:$`);
const VALUE = /^\S{1,6}$/;

/** Read the text of a pupil's grade summary, copied from iSAMS, into one row per subject. */
export function parseGradeSheet(text: string): SheetRow[] {
  const rows: SheetRow[] = [];
  let cur: SheetRow | null = null;
  let expectHead = false;
  let pending = '';
  const start = (subject: string, set = '') => {
    const name = tidySubject(subject);
    if (!name) return;
    cur = { subject: name, set: set.trim(), author: '', date: '', grades: {} };
    rows.push(cur);
  };
  // Copying from a web page can put a label and its value in neighbouring cells; tabs split them.
  const cells = text
    .replace(/\r/g, '')
    .split('\n')
    .flatMap((l) => l.split(/\t+/))
    .map((s) => s.replace(/ /g, ' ').trim())
    .filter(Boolean);
  for (const line of cells) {
    let m: RegExpMatchArray | null;
    if (expectHead) {
      expectHead = false;
      m = line.match(SUBJECT_SET);
      if (m) start(m[1], m[2]);
      continue;
    }
    if (pending) {
      const label = pending;
      pending = '';
      const row = cur as SheetRow | null;
      if (row && WHO.test(label)) {
        row.author = line;
        continue;
      }
      if (row && VALUE.test(line)) {
        row.grades[gradeKey(label)] = line;
        continue;
      }
    }
    if (HEAD_ALONE.test(line)) {
      expectHead = true;
      continue;
    }
    if ((m = line.match(HEAD)) || (m = line.match(BARE))) {
      start(m[1], m[2]);
      continue;
    }
    const row = cur as SheetRow | null;
    if (!row) continue;
    if ((m = line.match(BY))) row.author = m[1].trim();
    else if (DATE.test(line)) row.date = line;
    else if ((m = line.match(GRADE))) row.grades[gradeKey(m[1])] = m[2];
    else if ((m = line.match(LABEL_ONLY))) pending = m[1];
  }
  const kept = rows.filter((r) => Object.keys(r.grades).length);
  // Two sets in one subject (two English teachers, say) keep their set codes apart.
  const seen = new Map<string, number>();
  for (const r of kept) seen.set(r.subject.toLowerCase(), (seen.get(r.subject.toLowerCase()) ?? 0) + 1);
  for (const r of kept) if ((seen.get(r.subject.toLowerCase()) ?? 0) > 1 && r.set) r.subject = `${r.subject} (${r.set})`;
  return kept;
}

/** Pupils whose forename (or known-as name) and surname both appear in the text. */
export function namesIn(text: string, pupils: Pupil[]): Pupil[] {
  const words = new Set(text.toLowerCase().match(/[a-z][a-z'’-]*/g) ?? []);
  const has = (name: string) => {
    const parts = name.toLowerCase().split(/\s+/).filter(Boolean);
    return parts.length > 0 && parts.every((w) => words.has(w));
  };
  return pupils.filter((p) => p.surname && has(p.surname) && ((p.forename && has(p.forename)) || (p.preferred && has(p.preferred))));
}

export interface Headline {
  id: string;
  tone: 'strength' | 'support';
  /**
   * How the headline is framed, following the grade descriptors: Strength (1s and 2s), Relative strength (the
   * pupil's best, but 3s), Room to improve (3s: sound, with room for improvement), Needs work (4s), Concern (5s).
   */
  label: string;
  text: string;
  /** A low-emphasis subject (Core PE, say), offered only because it stands well apart from the rest. */
  minor?: boolean;
}

export interface AnalyseOpts {
  /** Supplementary subjects that carry little weight: left out of the pupil's usual grades, and headlines only when far apart. */
  minor?: (subject: string) => boolean;
  /** Fifth Form: attainment is the current GCSE grade (9 best), not on the 1 to 5 scale. */
  gcse?: boolean;
}

/** A test for the low-emphasis subjects listed in Settings ("Core PE, Learning Support, …"). */
export function minorTest(list: string): (subject: string) => boolean {
  const words = (s: string) => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  const items = list.split(/[,;\n]/).map(words).filter(Boolean);
  if (!items.length) return () => false;
  return (subject) => {
    const s = ` ${words(subject.replace(/\([^)]*\)/g, ' '))} `;
    return items.some((i) => s.includes(` ${i} `));
  };
}

/** Framing for a support headline from the weakest grade it describes. */
const supportLabel = (v: number) => (v >= 5 ? 'Concern' : v >= 4 ? 'Needs work' : 'Room to improve');
const strengthLabel = (v: number) => (v >= 3 ? 'Relative strength' : 'Strength');

export interface Analysis {
  /** Grade columns, in the order they first appear. */
  keys: string[];
  /** Columns on the 1 to 5 scale; only these are used to pick headlines. */
  usable: string[];
  /** The pupil's usual (most common) grade in each usable column. */
  usual: Record<string, number>;
  /** Candidates, strongest signal first within each tone. */
  headlines: Headline[];
  /** The one or two the app suggests. */
  picked: string[];
  /** Said instead when nothing stands out. */
  note: string;
}

type G = { k: string; v: number };

const num = (v?: string) => (v && /^\s*\d+(?:\.\d+)?\s*$/.test(v) ? Number(v) : NaN);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const mode = (xs: number[], prefer: 'low' | 'high') => {
  const c = new Map<number, number>();
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c].sort((a, b) => b[1] - a[1] || (prefer === 'low' ? a[0] - b[0] : b[0] - a[0]))[0];
};
const isAttainment = (k: string) => /attain/i.test(k);
const lower = (k: string) => (k === k.toUpperCase() ? k : k.toLowerCase());
const fmt = (m: number) => (Number.isInteger(m) ? String(m) : `${Math.floor(m)} or ${Math.ceil(m)}`);
export const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/**
 * Pick out what matters in a pupil's grades: the subjects that stand out as strongest,
 * those where support is needed, and any habit (participation, say) that runs across subjects.
 * Everything is judged against the pupil's own usual grades, not against other pupils.
 */
export function analyse(all: SheetRow[], opts: AnalyseOpts = {}): Analysis {
  const keys: string[] = [];
  for (const r of all) for (const k of Object.keys(r.grades)) if (!keys.includes(k)) keys.push(k);
  // Low-emphasis subjects do not set the pupil's usual grades; if every subject is one, they all count.
  const isMinor = (r: SheetRow) => !!opts.minor?.(r.subject);
  const rows = all.some((r) => !isMinor(r)) ? all.filter((r) => !isMinor(r)) : all;
  const minorRows = rows === all ? [] : all.filter(isMinor);
  const values = (k: string, from = rows) => from.map((r) => num(r.grades[k])).filter((n) => !isNaN(n));
  const usable = keys.filter((k) => {
    if (opts.gcse && attainmentHeading(k)) return false;
    const ns = values(k, all);
    return ns.length > 0 && ns.every((n) => n >= SCALE.best && n <= SCALE.worst);
  });
  // "Usually" is the grade the pupil gets most often; a tie goes to the one nearer the middle, then the weaker.
  const usual: Record<string, number> = {};
  for (const k of usable) {
    const vs = values(k).length ? values(k) : values(k, all);
    const mid = median(vs);
    const c = new Map<number, number>();
    for (const v of vs) c.set(v, (c.get(v) ?? 0) + 1);
    usual[k] = [...c].sort((a, b) => b[1] - a[1] || Math.abs(a[0] - mid) - Math.abs(b[0] - mid) || b[0] - a[0])[0][0];
  }
  const empty = (note: string): Analysis => ({ keys, usable, usual, headlines: [], picked: [], note });
  if (!all.length) return empty('');
  const gcseHeads = opts.gcse ? gcseHeadlines(rows, keys.filter(attainmentHeading)) : [];
  if (!usable.length)
    return gcseHeads.length
      ? { keys, usable, usual, headlines: gcseHeads, picked: gcseHeads.slice(0, 2).map((h) => h.id), note: '' }
      : empty('None of these grades is on the 1 to 5 scale, so no headlines are picked.');

  const att = usable.find(isAttainment);
  const weight = (k: string) => (k === att ? 2 : 1);
  const scored = (from: SheetRow[]) =>
    from
      .map((r) => {
        const g: G[] = usable.flatMap((k) => (isNaN(num(r.grades[k])) ? [] : [{ k, v: num(r.grades[k]) }]));
        const w = g.reduce((s, x) => s + weight(x.k), 0);
        return { subject: r.subject, g, score: w ? g.reduce((s, x) => s + x.v * weight(x.k), 0) / w : NaN };
      })
      .filter((x) => x.g.length);
  const subjects = scored(rows);
  const baseline = median(subjects.map((x) => x.score));

  const extremes: Record<string, { best: number; nBest: number; worst: number; nWorst: number }> = {};
  for (const k of usable) {
    const vs = values(k).length ? values(k) : values(k, all);
    const best = Math.min(...vs);
    const worst = Math.max(...vs);
    extremes[k] = { best, worst, nBest: vs.filter((v) => v === best).length, nWorst: vs.filter((v) => v === worst).length };
  }
  const better = (x: G) => x.v <= usual[x.k] - 1;
  // A 1 or a 2 is never something to improve on: the descriptors call them exemplary and positive.
  const worse = (x: G) => x.v >= 3 && (x.v >= usual[x.k] + 1 || x.v >= 4);
  const extreme = (x: G, tone: Headline['tone']) => {
    const e = extremes[x.k];
    return tone === 'strength' ? x.v === e.best && e.nBest === 1 && better(x) : x.v === e.worst && e.nWorst === 1 && x.v > usual[x.k];
  };
  const usuals = (xs: G[]) => [...new Set(xs.map((x) => fmt(usual[x.k])))].join(' or ');

  const describe = (subject: string, g: G[], tone: Headline['tone']) => {
    const items = g.filter(tone === 'strength' ? better : worse);
    if (g.length >= 3 && new Set(g.map((x) => x.v)).size === 1)
      return `${subject}: ${g[0].v} in every area${items.length ? ` (usually ${usuals(items)} for ${list(items.map((x) => lower(x.k)))})` : ''}`;
    // Attainment leads: it is the academic measure the rest explain.
    const show = (items.length ? items : g).slice().sort((a, b) => Number(b.k === att) - Number(a.k === att));
    const groups = new Map<number, G[]>();
    for (const x of show) groups.set(x.v, [...(groups.get(x.v) ?? []), x]);
    const parts = [...groups].map(([v, xs]) => {
      const head = xs.length === 1 ? `${lower(xs[0].k)} ${v}` : `${v} for ${list(xs.map((x) => lower(x.k)))}`;
      if (!items.length) return head;
      const note = xs.every((x) => extreme(x, tone)) ? `the ${tone === 'strength' ? 'best' : 'weakest'} in any subject` : `usually ${usuals(xs)}`;
      return `${head} (${note})`;
    });
    return `${subject}: ${parts.join('; ')}`;
  };
  const labelFor = (g: G[], tone: Headline['tone']) => {
    const items = g.filter(tone === 'strength' ? better : worse);
    const shown = items.length ? items : g;
    return tone === 'strength' ? strengthLabel(Math.min(...shown.map((x) => x.v))) : supportLabel(Math.max(...shown.map((x) => x.v)));
  };

  type Cand = Headline & { signal: number; tie: number[] };
  const cands: Cand[] = [];
  for (const s of subjects) {
    const hasAtt = !att || s.g.some((x) => x.k === att);
    const nBetter = s.g.filter(better).length;
    const nWorse = s.g.filter(worse).length;
    const strong = hasAtt && !s.g.some((x) => x.v >= 4) && (s.score <= baseline - 0.5 || s.g.some((x) => better(x) && x.v <= 2));
    const weak = nWorse > 0 && (s.score >= baseline + 0.5 || s.g.some((x) => x.v >= 4));
    const attV = s.g.find((x) => x.k === att)?.v ?? 9;
    if (strong)
      cands.push({
        id: `+:${s.subject.toLowerCase()}`, tone: 'strength', label: labelFor(s.g, 'strength'), text: describe(s.subject, s.g, 'strength'),
        signal: baseline - s.score + 0.25 * nBetter, tie: [Math.min(...s.g.map((x) => x.v)), attV],
      });
    else if (weak)
      cands.push({
        id: `-:${s.subject.toLowerCase()}`, tone: 'support', label: labelFor(s.g, 'support'), text: describe(s.subject, s.g, 'support'),
        signal: s.score - baseline + 0.25 * nWorse, tie: [-Math.max(...s.g.map((x) => x.v)), -attV],
      });
  }
  // A low-emphasis subject is offered only when it stands well apart from the pupil's other subjects.
  const minorCands: Cand[] = [];
  for (const s of scored(minorRows)) {
    const gap = s.score - baseline;
    if (Math.abs(gap) < 1.5) continue;
    const tone: Headline['tone'] = gap < 0 ? 'strength' : 'support';
    if (tone === 'support' && !s.g.some((x) => x.v >= 3)) continue;
    minorCands.push({
      id: `${tone === 'strength' ? '+' : '-'}:${s.subject.toLowerCase()}`, tone, minor: true,
      label: labelFor(s.g, tone), text: `${describe(s.subject, s.g, tone)} (a low-emphasis subject, well apart from the rest)`,
      signal: Math.abs(gap), tie: [0, 0],
    });
  }

  // Habits across subjects: one column well apart from the others (attainment is a different kind of measure).
  // Too few subjects and a pattern is noise.
  const habits = usable.filter((k) => k !== att && values(k).length >= 6);
  if (habits.length >= 2) {
    const means = Object.fromEntries(habits.map((k) => [k, mean(values(k))]));
    for (const k of habits) {
      const others = habits.filter((o) => o !== k);
      const diff = means[k] - mean(others.map((o) => means[o]));
      const tone: Headline['tone'] | null = diff >= 0.4 && means[k] >= 2.5 ? 'support' : diff <= -0.4 && means[k] <= 2.5 ? 'strength' : null;
      if (!tone) continue;
      const [m, n] = mode(values(k), tone === 'strength' ? 'low' : 'high');
      if (n * 2 <= values(k).length) continue;
      if (tone === 'support' && m < 3) continue;
      const om = others.map((o) => mode(values(o), tone === 'strength' ? 'high' : 'low')[0]);
      const versus = new Set(om).size === 1 && om[0] !== m ? `, where ${list(others.map(lower))} ${others.length > 1 ? 'are' : 'is'} mostly ${om[0]}s` : '';
      cands.push({
        id: `${tone === 'strength' ? '+' : '-'}habit:${k.toLowerCase()}`, tone,
        label: tone === 'strength' ? strengthLabel(m) : supportLabel(m),
        text: `${k} is the ${tone === 'strength' ? 'strongest' : 'weakest'} area across subjects: mostly ${m}s (${n} of ${values(k).length})${versus}`,
        signal: Math.abs(diff) * 1.5, tie: [0, 0],
      });
    }
  }

  const rank = (a: Cand, b: Cand) => b.signal - a.signal || a.tie[0] - b.tie[0] || a.tie[1] - b.tie[1] || a.text.localeCompare(b.text);
  const strengths = cands.filter((c) => c.tone === 'strength').sort(rank).slice(0, 4);
  const supports = cands.filter((c) => c.tone === 'support').sort(rank).slice(0, 4);
  let note = '';
  if (!strengths.length && !supports.length && !minorCands.length && !gcseHeads.length) {
    const vals = usable.flatMap((k) => values(k));
    const [m] = mode(vals, 'low');
    const n = subjects.length;
    if (m <= 2) strengths.push({ id: '+steady', tone: 'strength', label: 'Strength', text: `Consistently strong: mostly ${m}s across ${n} subjects`, signal: 0, tie: [0, 0] });
    else if (m >= 4) supports.push({ id: '-steady', tone: 'support', label: supportLabel(m), text: `${m >= 5 ? 'A concern' : 'Needs work'} across the board: mostly ${m}s across ${n} subjects`, signal: 0, tie: [0, 0] });
    else note = `Nothing stands out: mostly ${m}s across ${n} subjects, which is sound with room for improvement.`;
  }
  // A low-emphasis subject is picked only where no main subject gives a headline of the same kind.
  const minorS = minorCands.filter((c) => c.tone === 'strength').sort(rank);
  const minorW = minorCands.filter((c) => c.tone === 'support').sort(rank);
  // In the Fifth Form the current GCSE grade leads the academic picture.
  const gcseS = gcseHeads.filter((h) => h.tone === 'strength');
  const gcseW = gcseHeads.filter((h) => h.tone === 'support');
  const topS = gcseS[0] ?? strengths[0] ?? minorS[0];
  const topW = gcseW[0] ?? supports[0] ?? minorW[0];
  const picked = topS && topW ? [topS.id, topW.id] : [...gcseHeads, ...strengths, ...supports, ...minorS, ...minorW].slice(0, 2).map((h) => h.id);
  const headlines = [...gcseS, ...strengths, ...gcseW, ...supports, ...minorS, ...minorW].map(({ id, tone, label, text, minor }) => ({ id, tone, label, text, ...(minor ? { minor } : {}) }));
  return { keys, usable, usual, headlines, picked, note };
}

/** Fifth Form: the subjects whose current GCSE grade stands two or more above or below the pupil's usual grade. */
function gcseHeadlines(rows: SheetRow[], atts: string[]): Headline[] {
  const k = atts[0];
  if (!k) return [];
  const gs = rows.map((r) => ({ subject: r.subject, v: num(r.grades[k]) })).filter((x) => !isNaN(x.v) && x.v >= 1 && x.v <= 9);
  if (gs.length < 3) return [];
  const mid = median(gs.map((x) => x.v));
  const out: Headline[] = [];
  for (const x of [...gs].sort((a, b) => b.v - a.v))
    if (x.v >= mid + 2) out.push({ id: `+gcse:${x.subject.toLowerCase()}`, tone: 'strength', label: 'Strength', text: `${x.subject}: current GCSE grade ${x.v} (usually ${fmt(mid)})` });
  for (const x of [...gs].sort((a, b) => a.v - b.v))
    if (x.v <= mid - 2) out.push({ id: `-gcse:${x.subject.toLowerCase()}`, tone: 'support', label: x.v <= 3 ? 'Needs work' : 'Room to improve', text: `${x.subject}: current GCSE grade ${x.v} (usually ${fmt(mid)})` });
  return out.slice(0, 4);
}

/** The headlines to use: the teacher's own choice where they made one, otherwise the app's. */
export function chosen(a: Analysis, focus?: string[]): Headline[] {
  const ids = focus ?? a.picked;
  return ids.map((id) => a.headlines.find((h) => h.id === id)).filter((h): h is Headline => !!h);
}

/** Every subject on one line, for the drafting prompt: "Art 2/3/3/3; Biology 2/3/2/4". */
export function gridText(rows: SheetRow[], keys: string[]): string {
  return rows.map((r) => `${r.subject} ${keys.map((k) => r.grades[k] || '-').join('/')}`).join('; ');
}

/** True when pasted text is a pupil's grade summary rather than a table of rows. */
export function looksLikeGradeSheet(text: string): boolean {
  const rows = parseGradeSheet(text);
  return rows.length >= 2 || (rows.length === 1 && /report\s*type/i.test(text));
}
