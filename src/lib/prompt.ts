import { band, KIND_LABEL, rule, type GradeScale, type Kind, type Limit, type Note, type Pupil, type Verdict, type Voice } from '../types';
import { AI_TELLS } from './checks';
import { isAttainment, LEVELS, legend, type Level } from './descriptors';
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
  others: { subject: string; text: string; grades: Record<string, string>; before?: Record<string, string>; minor?: boolean }[];
  current?: string;
  /** Every subject's grades this cycle, from the pupil's iSAMS grade summary. */
  grid?: { keys: string[]; text: string };
  /** The academic points the teacher wants made, picked from those grades. */
  headlines?: string[];
  /** Subject grades in the grid that have moved since that subject's last report. */
  moved?: string[];
  /** Fifth Form: the attainment grade is the current GCSE grade, 9 best. */
  gcse?: boolean;
  /** Low-emphasis subjects' grades (Core PE, Learning Support …), kept apart from the grid. */
  minorGrid?: string;
  /** Confirmed brothers and sisters, with my reports on them this cycle, which this report must not resemble. */
  siblings?: { pupil: Pupil; inBatch: boolean; reports: { kind: Kind; text: string }[] }[];
  /** The shape this pupil's report takes, different from each sibling's. */
  shape?: string;
}

export interface PromptInput {
  kind: Kind;
  subject: string;
  cycleName: string;
  limit: Limit;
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
  /** The low-emphasis subjects listed in Settings, for the instruction about them. */
  minorSubjects?: string;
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
  // The first law: within 10% of the hard limit. Drafts are asked for the middle of the band, so a little
  // miscounting either way still lands inside it.
  const b = band(r);
  const lo = Math.max(b.lo, Math.round(r.hard * 0.92));
  const hi = Math.max(lo, Math.round(r.hard * 0.98));
  const per = r.spaces ? 6 : 5; // characters to a word, with and without the spaces counted
  const length = chars
    ? `Each report must be between ${lo} and ${hi} characters ${r.spaces ? 'including' : 'not counting'} spaces (roughly ${Math.round(lo / per)} to ${Math.round(hi / per)} words). That is within 10% of the school's limit of ${r.hard} characters, and I use the space I am given: a report under ${b.lo} characters cannot go home, and the system will not take more than ${r.hard}, so that is an absolute ceiling. Count carefully, and reach the length with substance from what I have given you, never with padding.`
    : `Each report must be between ${lo} and ${hi} words: within 10% of the school's limit of ${r.hard} words. Under ${b.lo} words it cannot go home, and never more than ${r.hard}. Reach the length with substance, never with padding.`;
  const bannedMine = v.banned
    .split(/[\n,;]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const tells = AI_TELLS.map(([, label]) => label).filter((l) => !l.includes('…') && !l.includes('('));

  L.push(
    '<what_matters>',
    `Evidence. Everything you say about a pupil must come from what I have given you for that pupil: my notes, the grades, earlier reports${input.kind === 'subject' ? '' : ', the subject reports'}. Parents can tell at once when a report could be about anyone, so build each one around the particular incidents and details in my notes, and prefer one telling detail to three general virtues. Every report must still reach the length below. If I have given you little for a pupil, build it from what there is (the grades read through the descriptors, earlier reports${input.kind === 'subject' ? '' : ', the subject reports'}) rather than from generalities or invented examples, and add a final line beginning "QUERY:" telling me what would make it better.`,
    '',
    `Honesty. Where the grades or notes show a problem, say so plainly and kindly; do not soften it into nothing or bury it under praise. The grades appear elsewhere on the report, so refer to what lies behind them rather than reciting them.${input.briefs.some((b) => b.headlines?.length) ? ' Where I have picked academic headlines for a pupil, they are the points the academic part of the report should rest on: make them in words, without quoting grade numbers, and do not walk through every subject.' : ''}`,
    '',
    `Continuity. Where I have given the target from the last report, say how the pupil has got on with it. If I have given my judgement on it, keep to that judgement and use any detail I added; if I have not, judge from my notes and grades, and if they do not show it, leave it out rather than guess. Where a grade has risen or fallen since the last report and it matters, say so in words rather than reciting the grades. Do not reuse wording from the earlier report; a parent may read the two side by side.`,
    '',
    `Variety. These reports go home together and are compared in the car park. No two should open the same way or follow the same skeleton, and a phrase used in one should not turn up in another${habits.length ? ', apart from the recurring phrases of mine listed above, used sparingly' : ''}. Where my own habits above are fixed (how I open, how I close), keep to them and find the variety in what comes next.`,
    '',
    ...(input.briefs.some((b) => b.siblings?.length)
      ? [
          `Siblings. Where a pupil's brother or sister is named, their parents will read the two reports side by side, so the reports must be very different in syntax, style, structure and focus: a different way in, a different order, a different sentence rhythm, a different emphasis, and not one shared phrase or image. Follow the shape I give for each sibling exactly; it is chosen to differ from the other's. Never compare the siblings or mention one in the other's report.`,
          '',
        ]
      : []),
    ...(input.kind !== 'subject' && input.minorSubjects?.trim() && input.briefs.some((b) => b.minorGrid || b.others.some((o) => o.minor))
      ? [
          `Supplementary subjects. ${input.minorSubjects.trim().replace(/,\s*([^,]*)$/, ' and $1')} carry little weight: hardly mention them, and only where I have picked one as a headline because it stands well apart from the pupil's other subjects.`,
          '',
        ]
      : []),
    `Sounding like a person. Write plain, exact sentences of uneven length. Readers now recognise machine-written prose, and these give it away: lists of three adjectives or virtues; sentences balanced as "not only X but also Y"; a closing sentence that sums up what was just said; long dashes; and words such as ${tells.join(', ')}. Avoid all of them.${bannedMine.length ? ` I also never write: ${bannedMine.join('; ')}.` : ''}`,
    '',
    `Length. ${length}${r.paragraphs ? ' Paragraphs are fine where they help.' : ' Write each report as a single paragraph.'}`,
    '</what_matters>',
    '',
  );
  if (r.guidance.trim()) L.push('<this_round>', `What the school wants from these reports this time: ${masker.mask(r.guidance.trim())}`, '</this_round>', '');

  // Say which way numbered headings run, for those this batch actually gives as numbers.
  const numbered = new Map<string, string>();
  const graded: Record<string, string>[] = [];
  for (const b of input.briefs)
    for (const g of [b.grades, b.before ?? {}, ...b.previous.map((x) => x.grades), ...b.others.flatMap((o) => [o.grades, o.before ?? {}])]) {
      graded.push(g);
      for (const [k, v] of Object.entries(g)) if (v && isNumberGrade(v)) numbered.set(k.trim().toLowerCase(), k.trim());
    }
  for (const b of input.briefs) if (b.grid) graded.push(...gridGrades(b.grid));
  const gcse = input.briefs.some((b) => b.gcse);
  const scaleLines = [...numbered.values()]
    .filter((k) => scaleFor(input.scales, k) && !(gcse && isAttainment(k)))
    .map((k) => scaleWords(k, scaleFor(input.scales, k)!));
  const descriptors = legend(graded);
  if (descriptors.length || scaleLines.length) {
    L.push('<how_to_read_the_grades>');
    if (descriptors.length)
      L.push(
        "Attitude to Learning grades run from 1 (best) to 5 and mean exactly what the school's descriptors say. The grades given here mean:",
        ...descriptors.map((x) => `- ${x}`),
        `Frame them accordingly, in your own words rather than the descriptor's: ${([1, 2, 3, 4, 5] as Level[]).map((n) => `a ${n} is ${LEVELS[n].frame}`).join('; ')}.`,
      );
    if (gcse) L.push("For Fifth Form pupils, Attainment is the pupil's current GCSE grade, from 9 (best) to 1; it is not an Attitude to Learning grade.");
    if (scaleLines.length) L.push(`${scaleLines.join('. ')}.`);
    L.push('</how_to_read_the_grades>', '');
  }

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
    if (b.grid)
      L.push(
        `Grades in every subject this cycle, as ${b.grid.keys.join('/')} (${b.gcse ? 'Attainment is the current GCSE grade, 9 best; the others run from 1, the best, to 5' : '1 is the best grade, 5 the weakest'}): ${m(b.grid.text)}`,
      );
    if (b.minorGrid) L.push(`Supplementary subjects, to hardly mention: ${m(b.minorGrid)}`);
    if (b.headlines?.length) {
      L.push('Academic headlines I have picked from those grades:');
      for (const h of b.headlines) L.push(`- ${m(h)}`);
    }
    if (b.moved?.length) L.push(`Changed since each subject's last report: ${m(b.moved.join('; '))}`);
    if (b.others.length) {
      L.push(`Subject reports this cycle${!b.grid && b.others.some((o) => o.before) ? ' (grade changes are against each subject\'s last report)' : ''}:`);
      for (const o of b.others) {
        const og = b.grid ? '' : describeGrades(o.grades, o.before, input.scales);
        L.push(`- ${o.subject || 'Subject'}${o.minor ? ' (supplementary; hardly mention)' : ''}${og ? ` [${og}]` : ''}: ${m(o.text)}`);
      }
    }
    for (const sib of b.siblings ?? []) {
      const t = masker.token(sib.pupil.id);
      L.push(`Sibling: {{${t}}}${sib.inBatch ? ', also in this batch' : ''}. This report must read very differently from any report on {{${t}}}.`);
      for (const x of sib.reports) L.push(`My ${KIND_LABEL[x.kind]} report on {{${t}}} this cycle, not to be echoed in any way: ${masker.mask(x.text, sib.pupil)}`);
    }
    if (b.shape) L.push(`Shape for this report: ${b.shape}`);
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

export interface FixInput {
  kind: Kind;
  cycleName: string;
  limit: Limit;
  voice: Voice;
  items: { pupil: Pupil; text: string; notes: Note[]; grades?: string }[];
  everyone: Pupil[];
  hideWords: string;
}

/**
 * A short prompt to bring finished drafts into the length band without rewriting them: keep the teacher's
 * wording and structure, add substance from the notes where a report is short, cut the least important words
 * where it is long.
 */
export function buildFixPrompt(input: FixInput): { prompt: string; masker: Masker } {
  const masker = makeMasker(input.items.map((i) => i.pupil), input.everyone, input.hideWords);
  const r = rule(input.limit);
  const b = band(r);
  const lo = Math.max(b.lo, Math.round(r.hard * 0.92));
  const hi = Math.max(lo, Math.round(r.hard * 0.98));
  const unit = r.unit === 'chars' ? `characters${r.spaces ? ' including spaces' : ', not counting spaces'}` : 'words';
  const count = (t: string) => (r.unit === 'words' ? (t.trim().match(/\S+/g) ?? []).length : r.spaces ? t.trim().length : t.replace(/\s/g, '').length);
  const tells = AI_TELLS.map(([, label]) => label).filter((l) => !l.includes('…') && !l.includes('('));
  const L: string[] = [
    `I am a teacher at a British independent school, finishing my ${input.cycleName} ${KIND_LABEL[input.kind]} reports. Each report below is mine and nearly done, but outside the length it must be: between ${lo} and ${hi} ${unit} (within 10% of the school's limit of ${r.hard}, which is an absolute ceiling).`,
    '',
    'Bring each one into that range while changing as little as possible. Keep my wording, my order, my sentence rhythm and my voice. Where a report is short, add substance from my notes on that pupil (a specific moment, what lies behind a grade), never generalities or padding. Where it is long, cut the least important words; never cut the target or next step.',
    `Write as I do: British spelling, ${input.voice.contractions ? 'contractions where natural' : 'no contractions'}, no long dashes, and none of these words: ${tells.join(', ')}.`,
    '',
    "Pupils' names are placeholders such as {{P01}}; keep them exactly as given.",
    '',
    '<reports>',
  ];
  for (const it of input.items) {
    const m = (t: string) => masker.mask(t, it.pupil);
    const n = count(it.text);
    L.push(`<pupil id="${masker.token(it.pupil.id)}" pronouns="${pronouns(it.pupil.gender)}" now="${n} ${r.unit === 'chars' ? 'characters' : 'words'}" needs="${n < lo ? `about ${lo - n + Math.round((hi - lo) / 2)} more` : `about ${n - hi + Math.round((hi - lo) / 2)} fewer`}">`);
    if (it.grades) L.push(`Grades: ${it.grades}`);
    if (it.notes.length) {
      L.push('My notes this term:');
      for (const note of it.notes) L.push(`- ${m(note.text)}`);
    }
    L.push('<report>', m(it.text), '</report>', '</pupil>');
  }
  L.push(
    '</reports>',
    '',
    'Reply with each report in full, in the order given, each preceded by a line containing just its marker, like this:',
    '',
    '=== P01 ===',
    r.paragraphs ? 'The report text, with a blank line between paragraphs.' : 'The report text as a single paragraph.',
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

/** The grades in a grid line ("Art 2/3/3/3; Biology 2/3/2/4"), as one record per subject, for the descriptor legend. */
function gridGrades(grid: { keys: string[]; text: string }): Record<string, string>[] {
  return grid.text.split('; ').map((part) => {
    const vals = part.slice(part.lastIndexOf(' ') + 1).split('/');
    return Object.fromEntries(grid.keys.map((k, i) => [k, vals[i] && vals[i] !== '-' ? vals[i] : '']));
  });
}
