import { describe, expect, it } from 'vitest';
import { batchSize, band, DEFAULT_SETTINGS, rule, type Cycle, type Group, type Pupil, type Report } from '../types';
import { runChecks, siblingIssues, type CheckCtx } from './checks';
import { describe as describeGrade, isFifthForm, legend } from './descriptors';
import { analyse, minorTest, type SheetRow } from './grades';
import { buildFixPrompt, buildPrompt } from './prompt';
import { family, shapeFor, suggestions } from './siblings';
import { nextStep, roundSteps } from './thisRound';

// Fictional pupils throughout.
const pupil = (id: string, forename: string, surname: string, patch: Partial<Pupil> = {}): Pupil => ({
  id, isamsId: `S${id}`, forename, preferred: '', surname, gender: 'f', genderSrc: 'confirmed', year: '9', form: '', house: '', ...patch,
});

describe('the attitude to learning descriptors', () => {
  it('describes a grade in the school’s words', () => {
    expect(describeGrade('Behaviour', '3')).toMatch(/^3 \(Sound\): /);
    expect(describeGrade('Quality of Work', '5')).toMatch(/^5 \(/);
    expect(describeGrade('Attainment Grade', '3')).toBe('');
    expect(describeGrade('Behaviour', '7')).toBe('');
  });
  it('gives a legend line for each area used, with only the levels used', () => {
    const lines = legend([{ Preparation: '2', Behaviour: '3' }, { Behaviour: '4' }]);
    expect(lines).toHaveLength(2);
    expect(lines.find((l) => l.startsWith('Behaviour'))).toMatch(/3 = .*4 = /);
    expect(lines.find((l) => l.startsWith('Preparation'))).not.toMatch(/3 = /);
  });
  it('knows the Fifth Form however the year is written', () => {
    for (const year of ['11', 'Y11', 'Year 11', '5th Form', '5F', 'Fifth Form', 'Fifth']) expect(isFifthForm({ year, form: '' })).toBe(true);
    expect(isFifthForm({ year: '', form: '5W' })).toBe(true);
    for (const year of ['10', '4th Form', '5', 'L6', 'Year 1']) expect(isFifthForm({ year, form: '' })).toBe(false);
  });
});

const row = (subject: string, b: number, p: number, q: number, att?: number): SheetRow => ({
  subject, set: '', author: '', date: '', grades: { Preparation: String(q), Participation: String(p), Behaviour: String(b), ...(att ? { 'Attainment Grade': String(att) } : {}) },
});

describe('low-emphasis subjects', () => {
  const minor = minorTest(DEFAULT_SETTINGS.minorSubjects);
  it('matches the subjects in the list by name, whatever the bracketed code', () => {
    expect(minor('Core PE (3W/PE)')).toBe(true);
    expect(minor('Learning Support')).toBe(true);
    expect(minor('PSHE')).toBe(true);
    expect(minor('Physics')).toBe(false);
    expect(minor('English')).toBe(false);
  });
  it('never makes one a headline when it sits with the rest', () => {
    const rows = [row('English', 3, 3, 3), row('History', 3, 3, 3), row('Maths', 3, 3, 3), row('Core PE', 2, 2, 2)];
    const a = analyse(rows, { minor });
    expect(a.headlines.some((h) => /Core PE/.test(h.text))).toBe(false);
  });
  it('mentions one only when it stands well apart, and labels it', () => {
    const rows = [row('English', 3, 3, 3), row('History', 3, 3, 3), row('Maths', 3, 3, 3), row('Core PE', 1, 1, 1)];
    const a = analyse(rows, { minor });
    const h = a.headlines.find((x) => /Core PE/.test(x.text));
    expect(h?.minor).toBe(true);
    expect(h?.text).toMatch(/low-emphasis/);
  });
  it('frames a pupil of mostly 3s as sound with room for improvement', () => {
    const a = analyse([row('English', 3, 3, 3), row('History', 3, 3, 3), row('Maths', 3, 3, 3)]);
    expect(a.note).toMatch(/sound with room for improvement/);
  });
});

describe('Fifth Form attainment as the GCSE grade', () => {
  const rows = [row('English', 2, 2, 2, 6), row('History', 2, 2, 2, 6), row('Maths', 2, 2, 2, 8), row('Physics', 2, 2, 2, 6), row('French', 2, 2, 2, 3)];
  it('reads attainment as GCSE, not on the 1 to 5 scale, and picks out the standouts', () => {
    const a = analyse(rows, { gcse: true });
    expect(a.usable).not.toContain('Attainment Grade');
    expect(a.headlines.find((h) => h.tone === 'strength')?.text).toMatch(/Maths: current GCSE grade 8/);
    expect(a.headlines.find((h) => h.tone === 'support')?.text).toMatch(/French: current GCSE grade 3/);
  });
  it('tells the draft how to read the grade', () => {
    const p = pupil('1', 'Wren', 'Halloway', { year: '11' });
    const { prompt } = buildPrompt({
      kind: 'tutor', subject: '', cycleName: 'Lent 2027', limit: { unit: 'chars', max: 900, hard: 900 }, voice: DEFAULT_SETTINGS.voice, fingerprint: [], exemplars: [], lessons: [],
      briefs: [{ pupil: p, grades: {}, notes: [], previous: [], others: [], gcse: true, grid: { keys: ['Behaviour', 'Attainment Grade'], text: 'English 2/6; Maths 3/8' } }],
      everyone: [p], hideWords: '',
    });
    expect(prompt).toContain('<how_to_read_the_grades>');
    expect(prompt).toContain("Attainment is the pupil's current GCSE grade");
    expect(prompt).toMatch(/a 3 is sound/);
  });
});

describe('siblings', () => {
  const ana = pupil('1', 'Ana', 'Pemberton-Lowe');
  const ben = pupil('2', 'Ben', 'Pemberton-Lowe', { gender: 'm' });
  const twin = pupil('3', 'Ana', 'Pemberton-Lowe', { isamsId: 'S9' }); // the same child entered twice
  const cal = pupil('4', 'Cal', 'Pemberton-lowe ', { gender: 'm' });
  const other = pupil('5', 'Dot', 'Quayle');
  it('suggests pupils who share a surname, but not a duplicate record of one child', () => {
    const pairs = suggestions([ana, ben, twin, other]).map(([a, b]) => `${a.forename}+${b.forename}`);
    expect(pairs).toContain('Ana+Ben');
    expect(pairs).not.toContain('Ana+Ana');
    expect(pairs.some((x) => x.includes('Dot'))).toBe(false);
  });
  it('stops suggesting a pair once it is confirmed or ruled out', () => {
    expect(suggestions([{ ...ana, siblings: ['2'] }, ben])).toEqual([]);
    expect(suggestions([ana, { ...ben, notSiblings: ['1'] }])).toEqual([]);
  });
  it('gives each child in a family a different shape, and the same one every time', () => {
    const all = [{ ...ana, siblings: ['2'] }, { ...ben, siblings: ['4'] }, cal, other];
    expect(family(all[0], all).map((p) => p.id)).toEqual(['1', '2', '4']);
    const shapes = all.slice(0, 3).map((p) => shapeFor(p, all)!.name);
    expect(new Set(shapes).size).toBe(3);
    expect(shapeFor(all[0], all)!.name).toBe(shapes[0]);
    expect(shapeFor(other, all)).toBeUndefined();
  });
  it('flags shared wording and the same way in as red, and the same shape as amber', () => {
    const a = 'Ana has had a strong term in every lesson. She reads widely and writes with care. She should now plan each essay before she starts.';
    const b = 'Ben has had a strong term in his studies. He reads widely and argues well in class. He should now revise more regularly at home.';
    const ids = siblingIssues(a, { name: 'Ben', kind: 'tutor', text: b }, ['Ana', 'Ben']).map((i) => `${i.id}:${i.level}`);
    expect(ids).toContain('sib-words-Ben:error');
    expect(ids).toContain('sib-open-Ben:error');
    const different = siblingIssues('A quiet start gave way to real confidence by November, when Ana led the debate. Her written work is careful. Plan essays.', { name: 'Ben', kind: 'tutor', text: b }, ['Ana', 'Ben']);
    expect(different.filter((i) => i.level === 'error')).toEqual([]);
  });
  it('runs the sibling checks as part of a report’s checks', () => {
    const ctx: CheckCtx = { pupil: ana, roster: [ana, ben], kind: 'tutor', others: [], limit: { unit: 'words', max: 30, hard: 30 }, siblings: [{ name: 'Ben', kind: 'house', text: 'Ana and Ben both have had a strong term in every lesson this year.' }] };
    const ids = runChecks('Ana has had a strong term in every lesson this year and has grown in confidence in class, though she must now plan her essays with more care.', ctx).map((i) => i.id);
    expect(ids.some((i) => i.startsWith('sib-'))).toBe(true);
  });
  it('puts the sibling, masked, and the shape into the prompt', () => {
    const { prompt } = buildPrompt({
      kind: 'tutor', subject: '', cycleName: 'Lent 2027', limit: { unit: 'chars', max: 900, hard: 900 }, voice: DEFAULT_SETTINGS.voice, fingerprint: [], exemplars: [], lessons: [],
      briefs: [{ pupil: ana, grades: {}, notes: [], previous: [], others: [], siblings: [{ pupil: ben, inBatch: false, reports: [{ kind: 'house', text: 'Ben Pemberton-Lowe has thrived in the house.' }] }], shape: 'Open with one specific moment.' }],
      everyone: [ana, ben], hideWords: '',
    });
    expect(prompt).toContain('Siblings.');
    expect(prompt).toMatch(/Sibling: \{\{\w+\}\}/);
    expect(prompt).toContain('Shape for this report: Open with one specific moment.');
    expect(prompt).not.toMatch(/Ben|Pemberton/);
  });
});

describe('the length law', () => {
  it('runs every report to within 10% of the hard limit', () => {
    expect(band(rule({ unit: 'chars', max: 900, hard: 900 }))).toMatchObject({ lo: 810, hi: 900 });
    expect(band(rule({ unit: 'words', max: 150, hard: 150 }))).toMatchObject({ lo: 135, hi: 150 });
  });
  it('fits as many pupils into a prompt as sensible unless told otherwise', () => {
    expect(batchSize(10, rule({ unit: 'chars', max: 900, hard: 900 }))).toBe(10);
    expect(batchSize(0, rule({ unit: 'chars', max: 900, hard: 900 }))).toBe(60);
    expect(batchSize(0, rule({ unit: 'chars', max: 4000, hard: 4000 }))).toBe(20);
    expect(batchSize(0, rule({ unit: 'chars', max: 20000, hard: 20000 }))).toBe(8);
    expect(batchSize(0, rule({ unit: 'words', max: 250, hard: 250 }))).toBe(53);
  });
  it('asks for drafts outside the band to be brought in, keeping the wording', () => {
    const p = pupil('1', 'Wren', 'Halloway');
    const { prompt, masker } = buildFixPrompt({
      kind: 'subject', cycleName: 'Lent 2027', limit: { unit: 'chars', max: 600, hard: 600 }, voice: DEFAULT_SETTINGS.voice,
      items: [{ pupil: p, text: 'Wren Halloway works hard.', notes: [{ id: 'n', pupilId: '1', date: '2027-02-01', text: 'Wren led the poetry reading', context: '' }], grades: 'Effort 2' }],
      everyone: [p], hideWords: '',
    });
    expect(prompt).toContain('between 552 and 588 characters');
    expect(prompt).toContain('changing as little as possible');
    expect(prompt).toMatch(/needs="about \d+ more"/);
    expect(prompt).toContain('Grades: Effort 2');
    expect(prompt).not.toMatch(/Wren|Halloway/);
    expect(masker.leaks()).toEqual([]);
  });
});

describe('this round', () => {
  const cycle: Cycle = { id: 'c', name: 'Lent 2027', date: '2027-03-20', limits: { subject: { unit: 'chars', max: 100, hard: 100 }, tutor: { unit: 'chars', max: 100, hard: 100 }, house: { on: false } } } as Cycle;
  const a = pupil('1', 'Ana', 'Pemberton');
  const b = pupil('2', 'Ben', 'Pemberton', { genderSrc: 'assumed' });
  const groups: Group[] = [
    { id: 'g1', name: '9E1', kind: 'subject', subject: 'English', pupilIds: ['1', '2'] },
    { id: 'g2', name: 'Tutor', kind: 'tutor', subject: '', pupilIds: ['1'] },
  ];
  const rep = (id: string, pupilId: string, groupId: string, patch: Partial<Report> = {}): Report => ({
    id, cycleId: 'c', pupilId, groupId, kind: 'subject', subject: 'English', author: '', mine: true, grades: {}, text: '', aiDraft: '', query: '', status: 'todo', copied: false, updatedAt: 0, ...patch,
  });
  const base = { cycle, cycles: [cycle], groups, pupils: [a, b], notes: [], templates: [] };
  it('starts with what is missing, and says what to do next', () => {
    const steps = roundSteps({ ...base, reports: [] });
    expect(steps.map((s) => s.id)).toEqual(['pupils', 'pronouns', 'siblings', 'grades', 'notes', 'drafted', 'final', 'isams']);
    expect(steps.find((s) => s.id === 'pronouns')!.done).toBe(false);
    expect(nextStep(steps)!.id).toBe('pronouns');
    expect(steps.find((s) => s.id === 'drafted')!.detail).toBe('0 of 3 drafted');
  });
  it('ticks steps off as the round goes on, counting short drafts', () => {
    const pupils = [a, { ...b, genderSrc: 'confirmed' as const, notSiblings: ['1'] }];
    const reports = [
      rep('r1', '1', 'g1', { text: 'x'.repeat(95), status: 'final' }),
      rep('r2', '2', 'g1', { text: 'x'.repeat(40), status: 'draft' }),
      rep('r3', '1', 'g2', { kind: 'tutor', subject: '', text: 'x'.repeat(92), status: 'draft' }),
      rep('r4', '1', '', { mine: false, grades: { Behaviour: '2' } }),
    ];
    const steps = roundSteps({ ...base, pupils, reports });
    const s = Object.fromEntries(steps.map((x) => [x.id, x]));
    expect(s.pronouns.done && s.siblings.done && s.grades.done && s.drafted.done).toBe(true);
    expect(s.notes.optional).toBe(true);
    expect(s.final.detail).toBe('1 of 3 final; 1 draft outside the length band');
    expect(s.final.action).toBe('Fix length');
    expect(nextStep(steps)!.id).toBe('final');
  });
});

describe('low-emphasis subjects in the prompt', () => {
  const p = pupil('1', 'Wren', 'Halloway');
  const input = (others: { subject: string; text: string; grades: Record<string, string>; minor?: boolean }[]) => ({
    kind: 'tutor' as const, subject: '', cycleName: 'Lent 2027', limit: { unit: 'chars' as const, max: 900, hard: 900 }, voice: DEFAULT_SETTINGS.voice, fingerprint: [], exemplars: [], lessons: [],
    briefs: [{ pupil: p, grades: {}, notes: [], previous: [], others }], everyone: [p], hideWords: '', minorSubjects: 'Core PE, Learning Support',
  });
  it('says to hardly mention them, only when the pupil has one', () => {
    expect(buildPrompt(input([{ subject: 'History', text: 'Good.', grades: {} }])).prompt).not.toContain('Supplementary subjects.');
    const { prompt } = buildPrompt(input([{ subject: 'Core PE', text: 'Keen.', grades: {}, minor: true }]));
    expect(prompt).toContain('Supplementary subjects. Core PE and Learning Support carry little weight');
    expect(prompt).toContain('- Core PE (supplementary; hardly mention)');
  });
});
