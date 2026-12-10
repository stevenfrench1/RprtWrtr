import { band, gradeList, knownAs, KIND_LABEL, rule, type Kind, type Limit, type Pupil, type Report } from '../types';
import { pronounState } from './names';

export interface Issue {
  id: string;
  level: 'error' | 'warn' | 'info';
  msg: string;
  detail?: string;
}

/** Wording that readers have learned to associate with machine-written text. */
export const AI_TELLS: [RegExp, string][] = [
  [/\bdelv(e|es|ed|ing)\b/i, 'delve'],
  [/\btestament to\b/i, 'testament to'],
  [/\btapestry\b/i, 'tapestry'],
  [/\bshowcas(e|es|ed|ing)\b/i, 'showcase'],
  [/\bfoster(s|ed|ing)?\b/i, 'foster'],
  [/\bnavigat(e|es|ed|ing)\b/i, 'navigate'],
  [/\bjourney\b/i, 'journey'],
  [/\ba keen (eye|interest|sense|understanding)\b/i, 'a keen …'],
  [/\bcommendabl[ey]\b/i, 'commendable'],
  [/\bit is (clear|evident|worth noting) that\b/i, 'it is clear that'],
  [/\bnot only\b[^.]*\bbut also\b/i, 'not only … but also'],
  [/\bplay(s|ed)? an? (key|vital|pivotal|crucial|integral) role\b/i, 'plays a key role'],
  [/\b(moving|going) forward\b/i, 'moving forward'],
  [/(^|[.!?]\s+)(Overall|In conclusion|In summary|Ultimately),/m, 'summing-up opener (Overall, …)'],
  [/\bunlock(s|ing)? (his|her|their) (full |true )?potential\b/i, 'unlock potential'],
  [/\b(leverag|underscor|elevat|embrac)(e|es|ed|ing)\b/i, 'leverage / underscore / elevate / embrace'],
  [/\b(multifaceted|nuanced|robust|invaluable|exemplary|stellar|unwavering|remarkable)\b/i, 'stock adjective'],
  [/\bstriv(e|es|ing)\b/i, 'strive'],
  [/\b(shines?|flourish(es|ed|ing)?|thriv(e|es|ed|ing)|blossom(s|ed|ing)?)\b/i, 'shine / flourish / thrive'],
  [/\bbright future\b/i, 'bright future'],
  [/\bstands? out\b/i, 'stands out'],
  [/\bwell[- ]rounded\b/i, 'well-rounded'],
  [/—/, 'long dash (—)'],
];

const US_SPELLINGS: [RegExp, string][] = [
  [/\b(behavio|colo|favo|hono|labo|endeavo)r(s|ed|ing|able|ite)?\b/i, '-or for -our'],
  [/\b(organi|reali|recogni|analy|summari|priorit|emphasi)z(e|es|ed|ing|ation)\b/i, '-ize (check house style)'],
  [/\b(cent|theat|met)er\b/i, '-er for -re'],
  [/\bpracticing\b/i, 'practicing (practising)'],
  [/\b(math|gotten)\b/i, 'Americanism'],
];

const TARGET_RE =
  /\b(target|should|needs? to|must|aim(s|ing)? to|next step|would benefit|will benefit|encourage|focus on|work on|next term|next year|challenge for|if (he|she|they) (can|is|are|were)|urge|look to|has to|ought to|hope (that )?(he|she|they))\b/i;

export const splitSentences = (text: string): string[] =>
  (text.match(/[^.!?]+(?:[.!?]+["'’”)\]]*|$)/g) ?? []).map((s) => s.trim()).filter(Boolean);

export const wordCount = (text: string) => (text.trim().match(/\S+/g) ?? []).length;

/** Length as the cycle counts it: words, or characters with or without spaces. */
export const countLength = (text: string, limit: Limit) => {
  const r = rule(limit);
  return r.unit === 'words' ? wordCount(text) : r.spaces ? text.length : text.replace(/\s/g, '').length;
};

export type LengthState = 'empty' | 'short' | 'ok' | 'over';

/** Length against the first law: within 10% of the hard limit (and never over it). */
export function measure(text: string, limit: Limit) {
  const r = rule(limit);
  const n = countLength(text, r);
  const b = band(r);
  const state: LengthState = !n ? 'empty' : n > r.hard ? 'over' : n < b.lo ? 'short' : 'ok';
  return {
    n, lo: b.lo, hard: r.hard, aim: b.aim, state, over: n > r.hard,
    unit: r.unit === 'chars' ? (r.spaces ? 'characters' : 'characters, not counting spaces') : 'words',
  };
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

export function shingles(text: string, names: string[] = [], size = 5): Set<string> {
  const skip = new Set(names.map((n) => n.toLowerCase()));
  const words = norm(text).map((w) => (skip.has(w.replace(/'s$/, '')) ? '~' : w));
  const out = new Set<string>();
  for (let i = 0; i + size <= words.length; i++) out.add(words.slice(i, i + size).join(' '));
  return out;
}

/** Longest run of words two texts share, as a readable phrase. */
function sharedPhrases(a: string, b: string, names: string[], size = 5): string[] {
  const sb = shingles(b, names, size);
  const hits: string[] = [];
  let run: string[] = [];
  const flush = () => {
    if (run.length) hits.push(run.join(' '));
    run = [];
  };
  const skip = new Set(names.map((n) => n.toLowerCase()));
  const words = norm(a).map((w) => (skip.has(w.replace(/'s$/, '')) ? '~' : w));
  for (let i = 0; i + size <= words.length; i++) {
    const sh = words.slice(i, i + size).join(' ');
    if (sb.has(sh)) {
      if (!run.length) run = words.slice(i, i + size);
      else run.push(words[i + size - 1]);
    } else flush();
  }
  flush();
  return hits
    .filter((h) => !/^(~ )*~?$/.test(h))
    .map((h) => {
      const w = h.replace(/~/g, '…').split(' ');
      return w.length > 14 ? `${w.slice(0, 14).join(' ')} …` : w.join(' ');
    });
}

export const lastTarget = (text: string): string => {
  const hits = splitSentences(text).filter((s) => TARGET_RE.test(s));
  return hits[hits.length - 1] ?? '';
};

export interface CheckCtx {
  pupil: Pupil;
  roster: Pupil[]; // everyone whose name could be confused with this pupil's
  limit: Limit;
  kind: Kind;
  grades?: Record<string, string>; // this report's grades, checked against the cycle's grade headings
  others: { name: string; text: string }[]; // other reports in the same set this cycle
  previous?: string; // this pupil's last report of the same kind and subject
  /** The target that report set, when no verdict on it has been recorded yet. */
  unreviewedTarget?: string;
  banned?: string;
  /** My reports this cycle on the pupil's confirmed brothers and sisters, which this one must not resemble. */
  siblings?: { name: string; kind: Kind; text: string }[];
}

const word = (w: string) => new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u');

export function runChecks(text: string, ctx: CheckCtx): Issue[] {
  const issues: Issue[] = [];
  const t = text.trim();
  if (!t) return issues;
  const add = (id: string, level: Issue['level'], msg: string, detail?: string) =>
    issues.push({ id, level, msg, detail });
  const me = ctx.pupil;
  const myNames = [me.forename, me.preferred, me.surname].filter(Boolean);

  // Names
  const wrong = new Set<string>();
  for (const p of ctx.roster) {
    if (p.id === me.id) continue;
    for (const n of new Set([p.forename, p.preferred])) {
      if (n.length > 1 && !myNames.includes(n) && word(n).test(t)) wrong.add(n);
    }
  }
  if (wrong.size) add('name', 'error', `Another pupil's name appears: ${[...wrong].join(', ')}`);
  if (!myNames.some((n) => word(n).test(t))) add('noname', 'warn', `${knownAs(me)}'s name does not appear`);
  if (me.preferred && me.preferred !== me.forename && word(me.forename).test(t))
    add('formal', 'info', `Uses "${me.forename}"; known as "${me.preferred}"`);

  // Pronouns
  const he = /\b(he|him|his|himself|boy)\b/i.test(t);
  const she = /\b(she|her|hers|herself|girl)\b/i.test(t);
  // The other pronoun alone is a mistake; alongside the pupil's own it is usually a classmate, so only ask.
  if (me.gender === 'm' && she)
    he ? add('pronoun-mix', 'warn', 'Also contains she/her; check it refers to someone else')
       : add('pronoun', 'error', 'Contains she/her for a pupil recorded as male');
  if (me.gender === 'f' && he)
    she ? add('pronoun-mix', 'warn', 'Also contains he/him/his; check it refers to someone else')
        : add('pronoun', 'error', 'Contains he/him/his for a pupil recorded as female');
  const ps = pronounState(me);
  if (ps === 'confirmed' && me.gender === 'x' && (he || she)) add('pronoun', 'warn', 'Contains he or she; pupil is recorded as they/them');
  if (ps === 'assumed') add('assumed', 'warn', `Pronouns (${me.gender === 'm' ? 'he' : 'she'}) were assumed from the name; confirm them above`);
  if (ps === 'unset') add('unset', 'warn', 'Pronouns are not set; choose them above before drafting');

  // Leftovers from drafting
  const left = t.match(/\{\{?[^}]*\}?\}|\[\[[^\]]*\]\]|\b[PQ]\d{2}\b|\[(redacted|a teacher|email)\]|\bQUERY:|\bXX+\b|\bTBC\b/);
  if (left) add('placeholder', 'error', 'Unfinished placeholder left in the text', left[0]);

  // Length: within 10% of the hard limit, and never over it
  const r = rule(ctx.limit);
  const m = measure(t, r);
  if (m.state === 'over') add('length', 'error', `Over the hard limit: ${m.n} of ${m.hard} ${m.unit}; iSAMS would not take it`);
  else if (m.state === 'short')
    add('length', 'error', `Too short: ${m.n} ${m.unit}. Every report runs to within 10% of the hard limit, so at least ${m.lo} of ${m.hard}`, `${m.lo - m.n} more to reach it. Add from your notes or the grades rather than padding; Fix length on the set does several at once.`);
  if (!r.paragraphs && /\n/.test(t)) add('paras', 'warn', 'Has a line break; this cycle asks for a single paragraph');

  // Grades the cycle expects on every report of this type
  const blank = gradeList(r).filter((g) => !(ctx.grades?.[g] ?? '').trim());
  if (blank.length) add('grades', 'warn', `Grade${blank.length > 1 ? 's' : ''} not filled in: ${blank.join(', ')}`);

  // Machine-sounding wording
  const tells = AI_TELLS.filter(([re]) => re.test(t)).map(([, label]) => label);
  if (tells.length) add('tells', 'warn', 'Wording that can read as machine-written', tells.join('; '));
  const banned = (ctx.banned ?? '')
    .split(/[\n,;]/)
    .map((b) => b.trim())
    .filter((b) => b.length > 1 && t.toLowerCase().includes(b.toLowerCase()));
  if (banned.length) add('banned', 'warn', 'Uses a phrase on your never-use list', banned.join('; '));
  const triples = t.match(/\b[\w'-]+, [\w' -]+,? and [\w'-]+/g) ?? [];
  if (triples.length >= 2) add('triples', 'info', `${triples.length} lists of three; one is usually enough`);

  // Sentence rhythm
  const sents = splitSentences(t);
  const openers = sents.map((s) => norm(s)[0]).filter(Boolean);
  const pron = openers.filter((o) => ['he', 'she', 'they', (knownAs(me) || '').toLowerCase()].includes(o)).length;
  if (sents.length >= 4 && pron / sents.length > 0.7)
    add('openers', 'info', 'Most sentences open with the name or he/she; vary one or two');

  // Target, as strictly as the cycle asks
  if (r.target !== 'off' && !TARGET_RE.test(t))
    add('target', r.target === 'required' ? 'error' : 'warn', r.target === 'required' ? 'No target or next step; this cycle requires one' : 'No clear target or next step');
  if (ctx.unreviewedTarget?.trim())
    add('followup', 'info', "Last time's target has no verdict yet; mark it above the notes so drafts follow it up", `“${ctx.unreviewedTarget.trim()}”`);

  // Repetition across the set and against last time
  const names = ctx.roster.flatMap((p) => [p.forename, p.preferred, p.surname]).filter(Boolean);
  const repeats: string[] = [];
  for (const o of ctx.others) {
    if (!o.text.trim()) continue;
    const shared = sharedPhrases(t, o.text, names).filter((p) => p.split(' ').length >= 6);
    if (shared.length) repeats.push(`${o.name}: “${shared[0]}”`);
  }
  if (repeats.length)
    add('repeat', 'warn', `Shares a phrase with ${repeats.length} other report${repeats.length > 1 ? 's' : ''} in this set`, repeats.slice(0, 4).join('\n'));
  if (ctx.previous) {
    const shared = sharedPhrases(t, ctx.previous, names).filter((p) => p.split(' ').length >= 6);
    if (shared.length) add('stale', 'warn', "Repeats wording from this pupil's last report", `“${shared[0]}”`);
  }

  // Brothers and sisters: their reports are read side by side at home
  for (const sib of ctx.siblings ?? []) issues.push(...siblingIssues(t, sib, names));

  // Tidiness
  if (/ {2,}/.test(t)) add('spaces', 'info', 'Double space');
  if (/\s[,.;:!?]/.test(t)) add('punct', 'info', 'Space before punctuation');
  if (/[a-z]$/i.test(t)) add('end', 'info', 'Does not end with a full stop');
  if (/(^|[.!?]\s+)[a-z]/.test(t)) add('caps', 'info', 'A sentence starts without a capital letter');
  const us = US_SPELLINGS.filter(([re]) => re.test(t)).map(([, l]) => l);
  if (us.length) add('us', 'info', 'Possible American spelling', us.join('; '));

  return issues;
}

export const worst = (issues: Issue[]) =>
  issues.some((i) => i.level === 'error') ? 'error' : issues.some((i) => i.level === 'warn') ? 'warn' : '';

/**
 * Drafts that can be marked final together: they have text and no red checks, the same rule
 * as marking one final by hand. Drafts with red checks are held back; finished and blank reports are left alone.
 */
export function finalisable<T extends { r: Pick<Report, 'id' | 'status' | 'text'> }>(rows: T[], issues: Map<string, Issue[]>) {
  const drafts = rows.filter((x) => x.r.status === 'draft' && x.r.text.trim());
  const red = (x: T) => (issues.get(x.r.id) ?? []).some((i) => i.level === 'error');
  return { ready: drafts.filter((x) => !red(x)), held: drafts.filter(red) };
}

const PRONOUNS = new Set(['he', 'she', 'they', 'his', 'her', 'their', 'him', 'them']);

/** The shape of a report: how each sentence opens (name, pronoun or other) and how long it runs. */
function shape(text: string, names: string[]) {
  const skip = new Set(names.map((n) => n.toLowerCase()));
  const sents = splitSentences(text);
  const kinds = sents.map((s) => {
    const w = norm(s)[0] ?? '';
    return skip.has(w.replace(/'s$/, '')) ? 'N' : PRONOUNS.has(w) ? 'P' : 'O';
  });
  const lens = sents.map((s) => wordCount(s));
  return { kinds, lens, avg: lens.reduce((a, b) => a + b, 0) / Math.max(lens.length, 1) };
}

/** The opening words of a text, with names and pronouns made alike, for comparing how two reports begin. */
const opening = (text: string, names: string[], n = 3) => {
  const skip = new Set(names.map((x) => x.toLowerCase()));
  return norm(splitSentences(text)[0] ?? '')
    .slice(0, n)
    .map((w) => (skip.has(w.replace(/'s$/, '')) ? '~' : PRONOUNS.has(w) ? 'P' : w))
    .join(' ');
};

/**
 * Compare a report with a sibling's report. Shared wording or the same way in is red: a parent reading the two
 * together would see it at once. The same overall shape (sentence count, how sentences open, rhythm) is amber.
 */
export function siblingIssues(t: string, sib: { name: string; kind: Kind; text: string }, names: string[]): Issue[] {
  const out: Issue[] = [];
  if (!sib.text.trim() || !t.trim()) return out;
  const whose = `${sib.name}'s ${KIND_LABEL[sib.kind]} report (a sibling)`;
  const shared = sharedPhrases(t, sib.text, names, 4).filter((p) => p.split(' ').length >= 4);
  if (shared.length) out.push({ id: `sib-words-${sib.name}`, level: 'error', msg: `Shares wording with ${whose}`, detail: shared.slice(0, 3).map((x) => `“${x}”`).join('\n') });
  const a = opening(t, names);
  if (a && a === opening(sib.text, names)) out.push({ id: `sib-open-${sib.name}`, level: 'error', msg: `Opens the same way as ${whose}`, detail: 'Siblings\' reports need a different way in.' });
  const x = shape(t, names);
  const y = shape(sib.text, names);
  const same = x.kinds.filter((k, i) => y.kinds[i] === k).length / Math.max(x.kinds.length, y.kinds.length, 1);
  const closeLen = Math.abs(x.avg - y.avg) <= Math.max(2, 0.15 * y.avg);
  if (x.kinds.length >= 3 && Math.abs(x.kinds.length - y.kinds.length) <= 1 && same >= 0.75 && closeLen)
    out.push({ id: `sib-shape-${sib.name}`, level: 'warn', msg: `Same shape as ${whose}`, detail: 'Same number of sentences, opened the same way, at the same rhythm. Change the order, the focus or the sentence lengths.' });
  const endA = opening(splitSentences(t).at(-1) ?? '', names, 2);
  const endB = opening(splitSentences(sib.text).at(-1) ?? '', names, 2);
  if (endA && endA === endB && x.kinds.length > 1) out.push({ id: `sib-end-${sib.name}`, level: 'warn', msg: `Ends the same way as ${whose}` });
  return out;
}
