import { knownAs, type Kind, type Limit, type Pupil } from '../types';
import { AI_TELLS, splitSentences, wordCount } from './checks';

/** Swap a pupil's own name for a neutral marker so a sentence can be reused. */
export function neutralise(text: string, p?: Pupil) {
  if (!p) return text;
  let out = text;
  for (const n of [p.forename, p.preferred].filter((x) => x && x.length > 1).sort((a, b) => b.length - a.length))
    out = out.replace(new RegExp(`(?<![\\p{L}])${n}(?![\\p{L}])`, 'gu'), '{{NAME}}');
  return out;
}

export const personalise = (text: string, p: Pupil) => text.replaceAll('{{NAME}}', knownAs(p));

/** One piece of the teacher's own writing: a past report, or one finished in the app. */
export interface Writing {
  id: string;
  /** As written. */
  raw: string;
  /** With the pupil's first name swapped for {{NAME}}, ready to study. */
  text: string;
  /** The pupil it is about, when that pupil is on file (so a prompt can mask every form of the name). */
  pupil?: Pupil;
  kind: Kind;
  subject: string;
  date: string;
  /** The file or cycle it came from, so examples can be drawn from several. */
  group: string;
  /** The teacher's notes on the pupil that it was written from, where they are on file (de-named like `text`). */
  notes?: string[];
}

/** Swap a name read from a past report for {{NAME}}. */
export function neutraliseName(text: string, name: string) {
  if (!name || name.length < 2) return text;
  return text.replace(new RegExp(`(?<![\\p{L}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'gu'), '{{NAME}}');
}

/** Swap every name a past report or note uses for the pupil for {{NAME}}. */
export const neutraliseNames = (text: string, ...names: (string | undefined)[]) => names.reduce<string>((t, n) => (n ? neutraliseName(t, n) : t), text);

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

/** How long the teacher's reports usually are, in the unit of the cycle's limit. */
export function usualLength(items: Writing[], kind: Kind, unit: Limit['unit'], spaces = true): number {
  const same = items.filter((w) => w.kind === kind);
  const src = (same.length >= 3 ? same : items).filter((w) => w.raw.trim().length > 80);
  if (src.length < 3) return 0;
  const size = (t: string) => (unit === 'words' ? wordCount(t) : spaces ? t.trim().length : t.replace(/\s/g, '').length);
  return median(src.map((w) => size(w.raw)));
}

// Words too common to make a phrase someone's own.
const STOP = new Set(
  'a an the and or but so of to in on at for with by from as is are was be been has have had he she they his her their him them it its this that which who i my me we our very also not more most well'.split(' '),
);
const NO_START = new Set('and or but so of to at for with by from as that which who'.split(' '));
const NO_END = new Set('a an the and or but so his her their its my our this that which who is are was be has have had'.split(' '));

const tokens = (sentence: string) =>
  sentence
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .match(/\{\{name\}\}|[\p{L}][\p{L}'-]*/gu) ?? [];

/** Phrases that turn up across many of the teacher's reports: the habits that make them sound like themselves. */
export function recurringPhrases(items: Writing[], max = 8): { phrase: string; share: number }[] {
  const texts = items.map((w) => w.text).filter((t) => t.trim().length > 80);
  if (texts.length < 5) return [];
  const df = new Map<string, number>();
  for (const t of texts) {
    const seen = new Set<string>();
    for (const s of splitSentences(t)) {
      const w = tokens(s);
      for (let n = 3; n <= 7; n++)
        for (let i = 0; i + n <= w.length; i++) {
          const g = w.slice(i, i + n);
          if (g.includes('{{name}}') || NO_START.has(g[0]) || NO_END.has(g[n - 1]) || g.every((x) => STOP.has(x))) continue;
          seen.add(g.join(' '));
        }
    }
    for (const g of seen) df.set(g, (df.get(g) ?? 0) + 1);
  }
  const floor = Math.max(3, Math.ceil(texts.length * 0.15));
  // Longest first, so "is a pleasure to teach" wins over "a pleasure to".
  const cands = [...df].filter(([, n]) => n >= floor).sort((a, b) => b[0].split(' ').length - a[0].split(' ').length || b[1] - a[1]);
  let kept: [string, number][] = [];
  // Two phrases that overlap end to start on a real word are usually one habit.
  const overlaps = (g: string, k: string) => {
    const gw = g.split(' ');
    const kw = k.split(' ');
    const joins = (a: string[], b: string[], o: number) => a.slice(-o).join(' ') === b.slice(0, o).join(' ') && a.slice(-o).some((x) => !STOP.has(x));
    for (let o = 1; o < Math.min(gw.length, kw.length); o++) if (joins(gw, kw, o) || joins(kw, gw, o)) return true;
    return false;
  };
  for (const [g, n] of cands) {
    const inside = kept.filter(([k]) => ` ${k} `.includes(` ${g} `));
    // The shorter phrase is the habit only when it is much commoner ("pleasure to teach" in all its forms).
    if (inside.some(([, kn]) => n < kn * 1.4)) continue;
    const rest = kept.filter((k) => !inside.includes(k));
    if (rest.some(([k]) => overlaps(g, k))) continue;
    kept = [...rest, [g, n]];
  }
  return kept
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([phrase, n]) => ({ phrase, share: n / texts.length }));
}

/** Measurable habits in the teacher's own past reports, phrased for a prompt. */
export function fingerprint(items: Writing[]): string[] {
  const texts = items.map((w) => w.text).filter((t) => t.trim().length > 80);
  if (texts.length < 3) return [];
  const sentLens: number[] = [];
  let nameFirst = 0;
  let semis = 0;
  let contractions = 0;
  let firstPerson = 0;
  let words = 0;
  const openers = new Map<string, number>();
  const endings = new Map<string, number>();
  for (const t of texts) {
    const sents = splitSentences(t);
    if (sents[0]?.startsWith('{{NAME}}')) nameFirst++;
    for (const s of sents) {
      sentLens.push(wordCount(s));
      const o = s.split(/\s+/).slice(0, 2).join(' ').replace(/[,;:]$/, '');
      openers.set(o, (openers.get(o) ?? 0) + 1);
    }
    const last = tokens(sents[sents.length - 1] ?? '');
    const seen = new Set<string>();
    for (let n = 3; n <= 6 && n <= last.length; n++) {
      const g = last.slice(-n);
      if (!g.includes('{{name}}') && !NO_START.has(g[0])) seen.add(g.join(' '));
    }
    for (const g of seen) endings.set(g, (endings.get(g) ?? 0) + 1);
    semis += (t.match(/;/g) ?? []).length;
    contractions += (t.match(/\b\w+n['’]t\b|\b(he|she|it|they|I)['’](s|ll|d|ve|re)\b/gi) ?? []).length;
    if (/(^|[^\p{L}])(I|I['’]m|I['’]ve|I['’]d|my|me)(?![\p{L}])/u.test(t)) firstPerson++;
    words += wordCount(t);
  }
  const avg = sentLens.reduce((a, b) => a + b, 0) / sentLens.length;
  const sd = Math.sqrt(sentLens.reduce((a, b) => a + (b - avg) ** 2, 0) / sentLens.length);
  const short = sentLens.filter((n) => n <= 8).length / sentLens.length;
  const pct = (n: number) => Math.round((n / texts.length) * 100);
  const lines = [
    `Sentences average ${Math.round(avg)} words and vary a good deal (typically ${Math.max(3, Math.round(avg - sd))} to ${Math.round(avg + sd)}); about ${Math.round(short * 100)}% are short, of eight words or fewer.`,
    `${pct(nameFirst)}% of reports open with the pupil's first name.`,
    semis / texts.length >= 0.5
      ? `Semi-colons are used freely (about ${(semis / texts.length).toFixed(1)} per report).`
      : 'Semi-colons are rare.',
    contractions / words > 0.004 ? 'Contractions appear naturally.' : 'Contractions are avoided.',
    firstPerson / texts.length >= 0.1
      ? `About ${pct(firstPerson)}% of reports speak in the first person ("I am pleased with …").`
      : 'Reports stay in the third person; I rarely say "I".',
  ];
  const top = [...openers.entries()]
    .filter(([o, n]) => n >= 3 && !o.startsWith('{{NAME}}'))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([o]) => `"${o} …"`);
  if (top.length) lines.push(`Frequent sentence openings: ${top.join(', ')}.`);
  const end = [...endings].filter(([, n]) => n >= Math.max(3, texts.length * 0.2)).sort((a, b) => b[0].length - a[0].length)[0];
  if (end) lines.push(`About ${pct(end[1])}% of reports end with "… ${end[0]}".`);
  return lines;
}

/**
 * A spread of the teacher's reports to imitate: the right kind and subject, near the length wanted, from several files.
 * Up to half are reports whose notes are on file, since they show how the teacher turns notes into a report; and
 * reports free of the wording the checks flag as machine-written go first, since the examples set the voice.
 */
export function pickExemplars(items: Writing[], kind: Kind, subject = '', target = 0, n = 6): Writing[] {
  const pool = items.filter((w) => w.raw.trim().length > 120);
  const sameKind = pool.filter((w) => w.kind === kind);
  let src = sameKind.length >= 2 ? sameKind : pool;
  const first = (s: string) => s.toLowerCase().split(' ')[0];
  const sameSubject = src.filter((w) => subject && first(w.subject) === first(subject));
  if (sameSubject.length >= 2) src = sameSubject;
  const fit = (w: Writing) => (target ? Math.abs(w.raw.length - target) / target : 0);
  // Each flagged word counts as being a quarter further from the length wanted.
  const tells = (w: Writing) => AI_TELLS.filter(([re]) => re.test(w.raw)).length;
  const score = (w: Writing) => fit(w) + tells(w) / 4;
  const out: Writing[] = [];
  // Group by file or cycle, best first, newest first among equals; then take one from each in turn.
  const spread = (from: Writing[], upTo: number) => {
    const groups = new Map<string, Writing[]>();
    for (const w of [...from].sort((a, b) => score(a) - score(b) || b.date.localeCompare(a.date))) groups.set(w.group, [...(groups.get(w.group) ?? []), w]);
    const lists = [...groups.values()].sort((a, b) => (b[0].date ?? '').localeCompare(a[0].date ?? ''));
    for (let round = 0; out.length < upTo && lists.some((l) => l.length > round); round++)
      for (const l of lists) if (l[round] && out.length < upTo && !out.includes(l[round])) out.push(l[round]);
  };
  spread(src.filter((w) => w.notes?.length), Math.ceil(n / 2));
  spread(src, n);
  return out;
}

export interface Phrase {
  text: string;
  count: number;
}

/** Every sentence the teacher has written before, de-named, for reuse. */
export function phraseBank(items: Writing[]): Phrase[] {
  const seen = new Map<string, Phrase>();
  for (const w of items) {
    for (const s of splitSentences(w.text)) {
      if (wordCount(s) < 5) continue;
      const key = s.toLowerCase();
      const hit = seen.get(key);
      if (hit) hit.count++;
      else seen.set(key, { text: s, count: 1 });
    }
  }
  return [...seen.values()];
}

/** What the teacher changed between the pasted draft and the finished report. */
export function learnLesson(draft: string, final: string): { before: string; after: string } | null {
  if (!draft.trim() || !final.trim() || draft.trim() === final.trim()) return null;
  const a = splitSentences(draft);
  const b = splitSentences(final);
  const sa = new Set(a);
  const sb = new Set(b);
  const before = a.filter((s) => !sb.has(s)).join(' ');
  const after = b.filter((s) => !sa.has(s)).join(' ');
  if (!before && !after) return null;
  return { before: before.slice(0, 600), after: after.slice(0, 600) };
}
