import { knownAs, type Pupil, type Report } from '../types';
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

/** Measurable habits in the teacher's own past reports, phrased for a prompt. */
export function fingerprint(mine: Report[], pupils: Map<string, Pupil>): string[] {
  const texts = mine.filter((r) => r.text.trim().length > 80);
  if (texts.length < 3) return [];
  const sentLens: number[] = [];
  let nameFirst = 0;
  let semis = 0;
  let contractions = 0;
  let words = 0;
  const openers = new Map<string, number>();
  for (const r of texts) {
    const t = neutralise(r.text, pupils.get(r.pupilId));
    const sents = splitSentences(t);
    if (sents[0]?.startsWith('{{NAME}}')) nameFirst++;
    for (const s of sents) {
      sentLens.push(wordCount(s));
      const o = s.split(/\s+/).slice(0, 2).join(' ').replace(/[,;:]$/, '');
      openers.set(o, (openers.get(o) ?? 0) + 1);
    }
    semis += (t.match(/;/g) ?? []).length;
    contractions += (t.match(/\b\w+n't\b|\b(he|she|it|they|I)'(s|ll|d|ve|re)\b/gi) ?? []).length;
    words += wordCount(t);
  }
  const avg = sentLens.reduce((a, b) => a + b, 0) / sentLens.length;
  const sd = Math.sqrt(sentLens.reduce((a, b) => a + (b - avg) ** 2, 0) / sentLens.length);
  const short = sentLens.filter((n) => n <= 8).length / sentLens.length;
  const lines = [
    `Sentences average ${Math.round(avg)} words and vary a good deal (typically ${Math.max(3, Math.round(avg - sd))} to ${Math.round(avg + sd)}); about ${Math.round(short * 100)}% are short, of eight words or fewer.`,
    `${Math.round((nameFirst / texts.length) * 100)}% of reports open with the pupil's first name.`,
    semis / texts.length >= 0.5
      ? `Semi-colons are used freely (about ${(semis / texts.length).toFixed(1)} per report).`
      : 'Semi-colons are rare.',
    contractions / words > 0.004 ? 'Contractions appear naturally.' : 'Contractions are avoided.',
  ];
  const top = [...openers.entries()]
    .filter(([o, n]) => n >= 3 && !o.startsWith('{{NAME}}'))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([o]) => `"${o} …"`);
  if (top.length) lines.push(`Frequent sentence openings: ${top.join(', ')}.`);
  return lines;
}

/**
 * A spread of the teacher's past reports to imitate: varied pupils and lengths. Up to half are reports
 * whose notes are on file (`paired`), since they show how the teacher turns notes into a report.
 */
export function pickExemplars(mine: Report[], chosen: string[], kind: Report['kind'], n = 4, paired: (r: Report) => boolean = () => false): Report[] {
  const pool = mine.filter((r) => r.text.trim().length > 120);
  const picked = pool.filter((r) => chosen.includes(r.id));
  if (picked.length) return picked.slice(0, 6);
  const sameKind = pool.filter((r) => r.kind === kind);
  // Reports free of the wording the checks flag as machine-written go first: the examples set the voice.
  const tells = (r: Report) => AI_TELLS.filter(([re]) => re.test(r.text)).length;
  const src = (sameKind.length >= 2 ? sameKind : pool).slice().sort((a, b) => tells(a) - tells(b) || b.updatedAt - a.updatedAt);
  const out: Report[] = [];
  const seenPupil = new Set<string>();
  const take = (rs: Report[], upTo: number) => {
    for (const r of rs) {
      if (out.length >= upTo) return;
      if (seenPupil.has(r.pupilId) || out.includes(r)) continue;
      seenPupil.add(r.pupilId);
      out.push(r);
    }
  };
  take(src.filter(paired), Math.ceil(n / 2));
  take(src, n);
  return out;
}

export interface Phrase {
  text: string;
  count: number;
}

/** Every sentence the teacher has written before, de-named, for reuse. */
export function phraseBank(mine: Report[], pupils: Map<string, Pupil>): Phrase[] {
  const seen = new Map<string, Phrase>();
  for (const r of mine) {
    for (const s of splitSentences(neutralise(r.text, pupils.get(r.pupilId)))) {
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
