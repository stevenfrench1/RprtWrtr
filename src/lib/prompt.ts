import type { GradeScale, Kind, Limit, Note, Pupil, Verdict, Voice } from '../types';
import { AI_TELLS } from './checks';
import { describeGrades, scaleFor, scaleWords } from './progress';
import { makeMasker, pronouns, type Masker } from './pseudo';

export interface PupilBrief {
  pupil: Pupil;
  grades: Record<string, string>;
  /** Grades in the last report that had any, to mark what has changed. */
  before?: Record<string, string>;
  beforeCycle?: string;
  notes: Note[];
  previous: { cycle: string; text: string; grades: Record<string, string>; mine?: boolean }[];
  /** The target set in the last report, and my verdict on it if I have given one. */
  target?: { cycle: string; text: string; mine?: boolean; verdict?: Verdict; note?: string };
  others: { subject: string; text: string; grades: Record<string, string>; before?: Record<string, string> }[];
  current?: string;
}

export interface PromptInput {
  kind: Kind;
  subject: string;
  cycleName: string;
  limit: Limit;
  voice: Voice;
  fingerprint: string[];
  exemplars: { text: string; pupil?: Pupil }[];
  lessons: { before: string; after: string; pupil?: Pupil }[];
  briefs: PupilBrief[];
  everyone: Pupil[];
  hideWords: string;
  /** Which way numeric grade headings run, by lower-cased heading. */
  scales?: Record<string, GradeScale>;
  instruction?: string;
}

const VERDICT_WORDS: Record<Verdict, string> = {
  met: 'met',
  partly: 'partly met',
  not: 'not yet met',
  unsure: 'too early to say; do not claim that it has or has not been met',
};

const gradeLine = (g: Record<string, string>) =>
  Object.entries(g)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}: ${v}`)
    .join('; ');

const KIND_BRIEF: Record<Kind, (subject: string) => string> = {
  subject: (s) =>
    `These are subject reports${s ? ` for ${s}` : ''}, written by the pupil's subject teacher. Each should say how the pupil is doing and how they go about the work, grounded in the particular things recorded in the notes, and should leave the pupil with one specific thing to do next.`,
  tutor: () =>
    `These are form tutor reports. The tutor sees the whole term: each report draws the subject reports together into a picture of the pupil (without repeating them, quoting them or naming teachers), adds what the tutor has seen for themselves, and gives the pupil one clear priority.`,
  house: () =>
    `These are housemaster's reports, the fullest and most personal report the family receives. Each is about the person first: character, contribution to the life of the house, how they treat others, what they do beyond the classroom. The academic picture is summarised from the subject reports in a few sentences rather than walked through subject by subject. It ends on what matters most for this pupil next.`,
};

export function buildPrompt(input: PromptInput): { prompt: string; masker: Masker } {
  const batch = input.briefs.map((b) => b.pupil);
  const masker = makeMasker(batch, input.everyone, input.hideWords);
  const v = input.voice;
  const L: string[] = [];
  const single = input.briefs.length === 1 && input.briefs[0].current?.trim();

  L.push(
    `I am a teacher at a British independent school and I am writing my ${input.cycleName} reports. Please draft ${single ? 'a revised report' : `${input.briefs.length} reports`} for me. I will read and edit every one before it goes to parents, so what I need from you is a first draft that sounds like me on a good day: a teacher who knows these children, not a summary assembled from data.`,
    '',
    KIND_BRIEF[input.kind](input.subject),
    '',
    `To protect the pupils, their names have been replaced with placeholders. In each report, write the pupil's placeholder exactly as given (for example {{P01}}) wherever I would use their first name; I will swap the names back afterwards. Placeholders beginning with Q are other pupils mentioned in my notes; leave other pupils out of the report. Do not invent names for anyone.`,
    '',
    '<my_voice>',
    `Register: ${v.tone.join('; ') || 'warm, direct and specific'}. Third person, British spelling and punctuation. ${v.contractions ? 'Contractions are fine.' : 'No contractions.'}`,
  );
  if (v.opening.trim()) L.push(`How I tend to open: ${v.opening.trim()}`);
  if (v.closing.trim()) L.push(`How I tend to close: ${v.closing.trim()}`);
  if (v.favourites.trim()) L.push(`Turns of phrase that are mine (use sparingly, never more than one per report): ${v.favourites.trim()}`);
  if (v.extra.trim()) L.push(`Other habits: ${v.extra.trim()}`);
  for (const f of input.fingerprint) L.push(f);
  L.push('</my_voice>', '');

  if (input.exemplars.length) {
    L.push(
      '<reports_i_have_written>',
      'These are real reports of mine, with {{NAME}} standing in for the pupil. Study the rhythm, the sentence lengths, the level of formality, how I praise and how I criticise. Imitate the manner, never the content: these pupils are not the ones you are writing about.',
    );
    input.exemplars.forEach((e, i) =>
      L.push(`<example n="${i + 1}">`, e.pupil ? masker.maskAs(e.text, e.pupil, '{{NAME}}') : masker.mask(e.text), '</example>'),
    );
    L.push('</reports_i_have_written>', '');
  }

  if (input.lessons.length) {
    L.push(
      '<how_i_edited_earlier_drafts>',
      'When you drafted for me before, I changed the following. Work out what I was objecting to in each case and write this batch the way I would have left it.',
    );
    for (const l of input.lessons) {
      const m = (t: string) => (l.pupil ? masker.maskAs(t, l.pupil, '{{NAME}}') : masker.mask(t));
      L.push(`<edit>`, `Draft said: ${m(l.before) || '(nothing)'}`, `I wrote instead: ${m(l.after) || '(I cut it)'}`, `</edit>`);
    }
    L.push('</how_i_edited_earlier_drafts>', '');
  }

  const max =
    input.limit.unit === 'chars'
      ? `${input.limit.max} characters including spaces (about ${Math.round(input.limit.max / 6)} words); the school's system cuts off anything longer, so aim for between ${Math.round(input.limit.max * 0.75)} and ${Math.round(input.limit.max * 0.95)}`
      : `${input.limit.max} words; aim for between ${Math.round(input.limit.max * 0.8)} and ${input.limit.max}`;
  const bannedMine = v.banned
    .split(/[\n,;]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const tells = AI_TELLS.map(([, label]) => label).filter((l) => !l.includes('…') && !l.includes('('));

  L.push(
    '<what_matters>',
    `Evidence. Everything you say about a pupil must come from what I have given you for that pupil: my notes, the grades, earlier reports${input.kind === 'subject' ? '' : ', the subject reports'}. Parents can tell at once when a report could be about anyone, so build each one around the particular incidents and details in my notes, and prefer one telling detail to three general virtues. If I have given you little for a pupil, write a shorter report and add a final line beginning "QUERY:" telling me what you would need to know; do not fill the space with generalities or invented examples.`,
    '',
    `Honesty. Where the grades or notes show a problem, say so plainly and kindly; do not soften it into nothing or bury it under praise. The grades appear elsewhere on the report, so refer to what lies behind them rather than reciting them.`,
    '',
    `Continuity. Where I have given the target from the last report, say how the pupil has got on with it. If I have given my judgement on it, keep to that judgement and use any detail I added; if I have not, judge from my notes and grades, and if they do not show it, leave it out rather than guess. Where a grade has risen or fallen since the last report and it matters, say so in words rather than reciting the grades. Do not reuse wording from the earlier report; a parent may read the two side by side.`,
    '',
    `Variety. These reports go home together and are compared in the car park. No two should open the same way or follow the same skeleton, and a phrase used in one should not turn up in another. Where my own habits above are fixed (how I open, how I close), keep to them and find the variety in what comes next.`,
    '',
    `Sounding like a person. Write plain, exact sentences of uneven length. Readers now recognise machine-written prose, and these give it away: lists of three adjectives or virtues; sentences balanced as "not only X but also Y"; a closing sentence that sums up what was just said; long dashes; and words such as ${tells.join(', ')}. Avoid all of them.${bannedMine.length ? ` I also never write: ${bannedMine.join('; ')}.` : ''}`,
    '',
    `Length. No report may exceed ${max}.`,
    '</what_matters>',
    '',
  );

  // Say which way numeric headings run, for the headings in this batch the teacher has set.
  const headings = new Set(
    input.briefs.flatMap((b) => [b.grades, b.before ?? {}, ...b.previous.map((x) => x.grades), ...b.others.flatMap((o) => [o.grades, o.before ?? {}])].flatMap((g) => Object.keys(g))),
  );
  const legend = [...new Map([...headings].map((k) => [k.trim().toLowerCase(), k.trim()])).values()]
    .filter((k) => scaleFor(input.scales, k))
    .map((k) => scaleWords(k, scaleFor(input.scales, k)!));
  if (legend.length) L.push(`How to read the grades. ${legend.join('. ')}.`, '');

  L.push('<pupils>');
  for (const b of input.briefs) {
    const p = b.pupil;
    const m = (t: string) => masker.mask(t, p);
    L.push(`<pupil id="${masker.token(p.id)}" pronouns="${pronouns(p.gender)}"${p.year ? ` year="${p.year}"` : ''}>`);
    const g = describeGrades(b.grades, b.before, input.scales);
    if (g) L.push(`Grades this time${b.before && b.beforeCycle ? ` (compared with ${b.beforeCycle})` : ''}: ${g}`);
    if (b.notes.length) {
      L.push('My notes this term:');
      for (const n of b.notes) L.push(`- ${n.date ? `(${n.date}) ` : ''}${m(n.text)}`);
    } else L.push('My notes this term: none recorded.');
    for (const pr of b.previous) {
      const pg = gradeLine(pr.grades);
      L.push(`${pr.mine === false ? 'Earlier report by another teacher' : 'My earlier report'} (${pr.cycle})${pg ? ` [${pg}]` : ''}: ${m(pr.text)}`);
    }
    if (b.target) {
      L.push(`Target set in ${b.target.mine === false ? 'the' : 'my'} ${b.target.cycle} report: ${m(b.target.text)}`);
      if (b.target.verdict)
        L.push(`My judgement on that target: ${VERDICT_WORDS[b.target.verdict]}.${b.target.note?.trim() ? ` ${m(b.target.note.trim())}` : ''}`);
    }
    if (b.others.length) {
      L.push(`Subject reports this cycle${b.others.some((o) => o.before) ? ' (grade changes are against each subject\'s last report)' : ''}:`);
      for (const o of b.others) {
        const og = describeGrades(o.grades, o.before, input.scales);
        L.push(`- ${o.subject || 'Subject'}${og ? ` [${og}]` : ''}: ${m(o.text)}`);
      }
    }
    if (b.current?.trim()) L.push(`My current draft: ${m(b.current)}`);
    L.push('</pupil>');
  }
  L.push('</pupils>', '');

  if (input.instruction?.trim())
    L.push(`For this ${single ? 'revision' : 'batch'} in particular: ${masker.mask(input.instruction.trim())}`, '');

  L.push(
    `Reply with the reports only, in the order given, each preceded by a line containing just its marker, like this:`,
    '',
    '=== P01 ===',
    'The report text as a single paragraph.',
    'QUERY: (only if you needed more from me)',
    '',
    'No introduction, no commentary and no sign-off around the reports.',
  );

  return { prompt: L.join('\n'), masker };
}

export interface Parsed {
  pupilId: string;
  text: string;
  query: string;
}

/** Split a pasted reply into reports and put the real names back. */
export function parseReply(reply: string, masker: Masker, batch: Pupil[]): Parsed[] {
  const byToken = new Map(batch.map((p) => [masker.token(p.id), p]));
  const re = /^[ \t>*#=_-]*\{{0,2}(P\d{2})\}{0,2}[ \t*#=_:-]*$/gm;
  const marks: { token: string; start: number; end: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(reply))) marks.push({ token: m[1], start: m.index, end: m.index + m[0].length });
  // A single-pupil reply may come back with no marker at all.
  if (!marks.length && batch.length === 1 && reply.trim())
    marks.push({ token: masker.token(batch[0].id), start: 0, end: 0 });
  const out: Parsed[] = [];
  marks.forEach((mk, i) => {
    const p = byToken.get(mk.token);
    if (!p || out.some((o) => o.pupilId === p.id)) return;
    const body = reply.slice(mk.end, marks[i + 1]?.start ?? reply.length);
    const lines = body.split('\n').map((l) => l.trim());
    const query = lines
      .filter((l) => /^\**QUERY:/i.test(l))
      .map((l) => l.replace(/^\**QUERY:\**\s*/i, ''))
      .join(' ');
    const text = lines
      .filter((l) => l && !/^\**QUERY:/i.test(l) && !/^```/.test(l))
      .join(' ')
      .replace(/\s+/g, ' ')
      .replace(/\s*—\s*/g, ', ')
      .trim();
    if (text) out.push({ pupilId: p.id, text: masker.restore(text), query: masker.restore(query) });
  });
  return out;
}
