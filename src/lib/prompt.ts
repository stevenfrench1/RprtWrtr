import { rule, type GradeScale, type Kind, type Limit, type Note, type Pupil, type Verdict, type Voice } from '../types';
import { AI_TELLS } from './checks';
import { describeGrades, isNumberGrade, scaleFor, scaleWords } from './progress';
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
  /** Every subject's grades this cycle, from the pupil's iSAMS grade summary. */
  grid?: { keys: string[]; text: string };
  /** The academic points the teacher wants made, picked from those grades. */
  headlines?: string[];
  /** Subject grades in the grid that have moved since that subject's last report. */
  moved?: string[];
}

export interface PromptInput {
  kind: Kind;
  subject: string;
  cycleName: string;
  limit: Limit;
  /** The teacher's usual length, in the limit's unit (0 or absent if not known). */
  usual?: number;
  voice: Voice;
  fingerprint: string[];
  /** Phrases that recur across the teacher's own reports. */
  habits?: string[];
  /** Past reports of mine, each with the notes it was written from where those are on file. */
  exemplars: { text: string; pupil?: Pupil; notes?: string[] }[];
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
    `These are subject reports${s ? ` for ${s}` : ''}, written by the pupil's ${s ? `${s} ` : 'subject '}teacher. Each should say how the pupil is doing and how they go about the work, grounded in the particular things recorded in the notes.`,
  tutor: () =>
    `These are form tutor reports. The tutor sees the whole term: each report draws the subject reports together into a picture of the pupil (without repeating them, quoting them or naming teachers) and adds what the tutor has seen for themselves.`,
  house: () =>
    `These are houseparent's reports, the fullest and most personal report the family receives. Each is about the person first: character, contribution to the life of the house, how they treat others, what they do beyond the classroom. The academic picture is summarised from the subject reports in a few sentences rather than walked through subject by subject.`,
};

const TARGET_BRIEF: Record<Kind, string> = {
  subject: 'leave the pupil with one specific thing to do next',
  tutor: 'give the pupil one clear priority',
  house: 'end on what matters most for this pupil next',
};

export function buildPrompt(input: PromptInput): { prompt: string; masker: Masker } {
  const batch = input.briefs.map((b) => b.pupil);
  const masker = makeMasker(batch, input.everyone, input.hideWords);
  const v = input.voice;
  const r = rule(input.limit);
  const L: string[] = [];
  const single = input.briefs.length === 1 && input.briefs[0].current?.trim();

  L.push(
    `I am a teacher at a British independent school and I am writing my ${input.cycleName} reports. Please draft ${single ? 'a revised report' : `${input.briefs.length} reports`} for me. I will read and edit every one before it goes to parents, so what I need from you is a first draft that sounds like me on a good day: a teacher who knows these children, not a summary assembled from data.`,
    '',
    `${KIND_BRIEF[input.kind](input.subject)}${r.target === 'off' ? ' No target or next step is wanted this time; do not add one.' : ` Each should ${TARGET_BRIEF[input.kind]}${r.target === 'required' ? ': a specific target is required, and I cannot submit a report without one' : ''}.`}`,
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
  const habits = input.habits ?? [];
  if (habits.length)
    L.push(
      `Phrases that recur across my reports and are part of how I sound: ${habits.map((h) => `"${h}"`).join('; ')}. Use them where they fit what you are saying, but not all in one report and not in the same place every time.`,
    );
  L.push('</my_voice>', '');

  if (input.exemplars.length) {
    const withNotes = input.exemplars.some((e) => e.notes?.length);
    const others = input.exemplars.some((e) => [e.text, ...(e.notes ?? [])].some((t) => t.includes('{{OTHER}}')));
    L.push(
      '<reports_i_have_written>',
      `These are real reports of mine, with {{NAME}} standing in for the pupil${others ? ' and {{OTHER}} for any other pupil' : ''}. Study the rhythm, the sentence lengths, the level of formality, how I praise and how I criticise. Imitate the manner, never the content: these pupils are not the ones you are writing about.` +
        (withNotes
          ? ' Where my notes on the pupil come first, they are what I had to go on: see what I kept, what I left out, what I added and how I turned shorthand into sentences, and do the same with the notes below.'
          : ''),
    );
    input.exemplars.forEach((e, i) => {
      const m = (t: string) => (e.pupil ? masker.maskAs(t, e.pupil, '{{NAME}}') : masker.mask(t));
      if (e.notes?.length)
        L.push(`<example n="${i + 1}">`, '<my_notes>', ...e.notes.map((n) => `- ${m(n)}`), '</my_notes>', '<my_report>', m(e.text), '</my_report>', '</example>');
      else L.push(`<example n="${i + 1}">`, m(e.text), '</example>');
    });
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

  const chars = r.unit === 'chars';
  let lo = r.min || Math.round(r.max * (chars ? 0.75 : 0.8));
  let hi = chars && !r.min ? Math.round(r.max * 0.95) : r.max;
  // Where my own reports run shorter than this, my usual length is part of my voice: keep near it, never under the minimum.
  const usual = input.usual && input.usual < hi ? input.usual : 0;
  if (usual) {
    lo = Math.max(r.min, Math.round(usual * 0.85));
    hi = Math.min(r.max, Math.max(lo + Math.round(usual * 0.1), Math.round(usual * 1.15)));
  }
  const per = r.spaces ? 6 : 5; // characters to a word, with and without the spaces counted
  const unitWord = chars ? 'characters' : 'words';
  const mineLen = !usual
    ? ''
    : usual < r.min
      ? ` My own reports usually run shorter (about ${usual} ${unitWord}); reach the minimum with more from my notes, not with padding, and stay near it.`
      : ` That is close to my usual length of about ${usual} ${unitWord}.`;
  const length = chars
    ? `Each report should be between ${lo} and ${hi} characters ${r.spaces ? 'including' : 'not counting'} spaces (roughly ${Math.round(lo / per)} to ${Math.round(hi / per)} words).${mineLen} The school's system will not take more than ${r.hard} characters, so that is an absolute ceiling; count carefully, because a report that is too long cannot be used.`
    : `Each report should be between ${lo} and ${hi} words, and never more than ${r.hard}.${mineLen}`;
  const bannedMine = v.banned
    .split(/[\n,;]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const tells = AI_TELLS.map(([, label]) => label).filter((l) => !l.includes('…') && !l.includes('('));

  L.push(
    '<what_matters>',
    `Evidence. Everything you say about a pupil must come from what I have given you for that pupil: my notes, the grades, earlier reports${input.kind === 'subject' ? '' : ', the subject reports'}. Parents can tell at once when a report could be about anyone, so build each one around the particular incidents and details in my notes, and prefer one telling detail to three general virtues. If I have given you little for a pupil, write a shorter report and add a final line beginning "QUERY:" telling me what you would need to know; do not fill the space with generalities or invented examples.`,
    '',
    `Honesty. Where the grades or notes show a problem, say so plainly and kindly; do not soften it into nothing or bury it under praise. The grades appear elsewhere on the report, so refer to what lies behind them rather than reciting them.${input.briefs.some((b) => b.headlines?.length) ? ' Where I have picked academic headlines for a pupil, they are the points the academic part of the report should rest on: make them in words, without quoting grade numbers, and do not walk through every subject.' : ''}`,
    '',
    `Continuity. Where I have given the target from the last report, say how the pupil has got on with it. If I have given my judgement on it, keep to that judgement and use any detail I added; if I have not, judge from my notes and grades, and if they do not show it, leave it out rather than guess. Where a grade has risen or fallen since the last report and it matters, say so in words rather than reciting the grades. Do not reuse wording from the earlier report; a parent may read the two side by side.`,
    '',
    `Variety. These reports go home together and are compared in the car park. No two should open the same way or follow the same skeleton, and a phrase used in one should not turn up in another${habits.length ? ', apart from the recurring phrases of mine listed above, used sparingly' : ''}. Where my own habits above are fixed (how I open, how I close), keep to them and find the variety in what comes next.`,
    '',
    `Sounding like a person. Write plain, exact sentences of uneven length. Readers now recognise machine-written prose, and these give it away: lists of three adjectives or virtues; sentences balanced as "not only X but also Y"; a closing sentence that sums up what was just said; long dashes; and words such as ${tells.join(', ')}. Avoid all of them.${bannedMine.length ? ` I also never write: ${bannedMine.join('; ')}.` : ''}`,
    '',
    `Length. ${length}${r.paragraphs ? ' Paragraphs are fine where they help.' : ' Write each report as a single paragraph.'}`,
    '</what_matters>',
    '',
  );
  if (r.guidance.trim()) L.push('<this_round>', `What the school wants from these reports this time: ${masker.mask(r.guidance.trim())}`, '</this_round>', '');

  // Say which way numbered headings run, for those this batch actually gives as numbers.
  const numbered = new Map<string, string>();
  for (const b of input.briefs)
    for (const g of [b.grades, b.before ?? {}, ...b.previous.map((x) => x.grades), ...b.others.flatMap((o) => [o.grades, o.before ?? {}])])
      for (const [k, v] of Object.entries(g)) if (v && isNumberGrade(v)) numbered.set(k.trim().toLowerCase(), k.trim());
  const legend = [...numbered.values()]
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
    if (b.grid) L.push(`Grades in every subject this cycle, as ${b.grid.keys.join('/')} (1 is the best grade, 5 the weakest): ${m(b.grid.text)}`);
    if (b.headlines?.length) {
      L.push('Academic headlines I have picked from those grades:');
      for (const h of b.headlines) L.push(`- ${m(h)}`);
    }
    if (b.moved?.length) L.push(`Changed since each subject's last report: ${m(b.moved.join('; '))}`);
    if (b.others.length) {
      L.push(`Subject reports this cycle${!b.grid && b.others.some((o) => o.before) ? ' (grade changes are against each subject\'s last report)' : ''}:`);
      for (const o of b.others) {
        const og = b.grid ? '' : describeGrades(o.grades, o.before, input.scales);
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
    r.paragraphs ? 'The report text, with a blank line between paragraphs.' : 'The report text as a single paragraph.',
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

/** Split a pasted reply into reports and put the real names back. Paragraph breaks are kept only when the cycle allows them. */
export function parseReply(reply: string, masker: Masker, batch: Pupil[], paragraphs = false): Parsed[] {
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
      .filter((l) => !/^\**QUERY:/i.test(l) && !/^```/.test(l))
      .join('\n')
      .split(/\n\s*\n/)
      .map((para) => para.replace(/\s+/g, ' ').replace(/\s*—\s*/g, ', ').trim())
      .filter(Boolean)
      .join(paragraphs ? '\n\n' : ' ');
    if (text) out.push({ pupilId: p.id, text: masker.restore(text), query: masker.restore(query) });
  });
  return out;
}
