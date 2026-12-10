import type { Pupil } from '../types';

/*
 * The school's Attitude to Learning descriptors. Every numbered grade from 1 to 5 under these headings means
 * exactly what the descriptor says, so drafts and the app's own wording follow them.
 */

export type Area = 'behaviour' | 'participation' | 'preparation' | 'quality';
export type Level = 1 | 2 | 3 | 4 | 5;

export const AREAS: { id: Area; title: string; match: RegExp }[] = [
  { id: 'behaviour', title: 'Behaviour for Learning', match: /^behaviou?r/i },
  { id: 'participation', title: 'Participation in Learning', match: /^participat/i },
  { id: 'preparation', title: 'Preparation for Learning', match: /^prepar/i },
  { id: 'quality', title: 'Quality of Work', match: /^quality/i },
];

export const DESCRIPTORS: Record<Area, Record<Level, string>> = {
  behaviour: {
    1: 'Consistently behaves in an exemplary manner. Demonstrates respect to peers and teachers. Behaviour always has a positive influence on peers.',
    2: 'Regularly behaves in an exemplary manner. Demonstrates respect to peers and teachers. Behaviour is having a positive influence on peers.',
    3: 'Usually follows classroom expectations but may occasionally need reminding. Responds positively to reminders.',
    4: 'Sometimes requires teacher intervention and sanctions. Occasionally disrupts the learning of others. Behaviour is at risk of having a negative influence on peers.',
    5: 'Frequently requires teacher intervention and sanctions. Frequently disrupts the learning of others. Behaviour is having a negative influence on peers.',
  },
  participation: {
    1: 'Very actively engages in learning, for example by: always asking pertinent questions and exploring linked themes; always responding to feedback by completing Next Steps tasks; taking ownership of learning and able to learn independently.',
    2: 'Positively engages in learning, for example by: frequently asking questions and linking ideas to wider learning; regularly responding to feedback by completing Next Steps tasks; often learning independently.',
    3: 'Regularly engages in learning, for example by: often asking questions and occasionally linking ideas; usually responding to feedback but may need prompting to complete Next Steps tasks; sometimes needing teacher prompting to engage.',
    4: 'Inconsistently engages in learning, for example by: sometimes showing interest in the subject matter and sometimes not; often not responding to feedback; often requiring teacher intervention in learning.',
    5: 'Lacks engagement in learning, for example by: showing little interest in the subject matter or in developing understanding; rarely responding to feedback; regularly requiring teacher intervention in learning; demonstrating reluctance to participate.',
  },
  preparation: {
    1: 'Always arrives to lessons ready to learn. Always arrives promptly and with the correct equipment.',
    2: 'Always, or almost always, arrives on time to lessons. May very occasionally arrive without the correct equipment.',
    3: 'Usually arrives on time to lessons and with the correct equipment. May occasionally arrive late or without the correct equipment.',
    4: 'Occasionally arrives unprepared, either by arriving late or without the correct equipment. There is a risk that this will have an impact on learning.',
    5: 'Frequently arrives late and/or without the correct equipment. This is having a negative impact on learning.',
  },
  quality: {
    1: 'Classwork and homework are completed to the highest standard and often exceed the requirements of the task. Homework is always submitted on time.',
    2: 'Classwork and homework are regularly completed to a high standard and meet the requirements of the task. Homework is always, or almost always, submitted on time.',
    3: 'Classwork is regularly completed to a high standard and meets the requirements of the task. Homework is usually completed within the deadline and to the expected standard.',
    4: 'Classwork and/or homework are often completed to the expected standard. Occasionally work is incomplete or missing. Homework may be submitted late.',
    5: 'Classwork and/or homework are regularly incomplete or not to the expected standard. Homework may regularly be submitted late or is regularly missing.',
  },
};

/** How each grade is to be framed in a report. A 3 is sound, with room for improvement; never a problem. */
export const LEVELS: Record<Level, { word: string; frame: string }> = {
  1: { word: 'Excellent', frame: 'exemplary: say so, with the specific detail that shows it' },
  2: { word: 'Good', frame: 'strong and positive: credit it plainly' },
  3: { word: 'Sound', frame: 'sound, with room for improvement: present it as secure and name the room to improve; never present a 3 as a problem or a weakness' },
  4: { word: 'Needs work', frame: 'needs work: inconsistent; say so plainly and give one concrete step' },
  5: { word: 'Concern', frame: 'a real concern: say honestly and kindly what must change' },
};

/** The school's own colours for each grade on the descriptor sheet. */
export const LEVEL_COLOUR: Record<Level, string> = { 1: '#0070c0', 2: '#00b050', 3: '#92d050', 4: '#ffc000', 5: '#ff0000' };

export const areaOf = (heading: string): Area | undefined => AREAS.find((a) => a.match.test(heading.trim()))?.id;
export const areaTitle = (a: Area) => AREAS.find((x) => x.id === a)!.title;

const level = (v: string): Level | undefined => {
  const n = Number(v.trim());
  return Number.isInteger(n) && n >= 1 && n <= 5 ? (n as Level) : undefined;
};

/** The descriptor for a grade under a heading, as "3 (Sound): Usually follows …", or '' when the heading has none. */
export function describe(heading: string, value: string): string {
  const a = areaOf(heading);
  const n = level(value);
  return a && n ? `${n} (${LEVELS[n].word}): ${DESCRIPTORS[a][n]}` : '';
}

/** Whether a heading is the attainment grade. */
export const isAttainment = (heading: string) => /attain/i.test(heading);

/**
 * Fifth Form (Year 11): the attainment grade is the pupil's current GCSE grade, 9 best and 1 weakest.
 * Read from the year group, or failing that the form ("5F", "5W").
 */
export function isFifthForm(p?: Pick<Pupil, 'year' | 'form'>): boolean {
  if (!p) return false;
  const y = p.year.trim();
  if (y) return /^(?:y(?:ea)?r?\s*)?11$|^5(?:th)?\s*f(?:orm)?$|^5th$|^fifth(?:\s*form)?$/i.test(y);
  return /^5(?:th|F)\b|^5[A-Z]$|^fifth\b/i.test(p.form.trim());
}

/**
 * The legend for a drafting prompt: for each descriptor heading these grades use, what each grade given means,
 * and how to frame it. Only the levels that actually appear are spelled out, to keep the prompt short.
 */
export function legend(grades: Record<string, string>[]): string[] {
  const used = new Map<Area, Set<Level>>();
  for (const g of grades)
    for (const [k, v] of Object.entries(g)) {
      const a = areaOf(k);
      const n = v ? level(v) : undefined;
      if (a && n) used.set(a, (used.get(a) ?? new Set()).add(n));
    }
  return AREAS.filter((a) => used.has(a.id)).map((a) => {
    const ns = [...used.get(a.id)!].sort();
    return `${a.title}: ${ns.map((n) => `${n} = ${DESCRIPTORS[a.id][n]}`).join(' ')}`;
  });
}
