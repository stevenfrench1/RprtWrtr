import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type Cycle, type Note, type Pupil, type Report } from '../types';
import type { Data } from '../ui';
import { earlierReports, lastTargetFor, makeBrief, notesFor, previousReports, reviewOf } from './brief';
import { runChecks } from './checks';
import { buildPrompt } from './prompt';
import { compareGrade, describeGrades, gradeChanges, gradeRank, numberHeadings, sameSubject, scalesWithDefaults, subjectKey, targetOf } from './progress';

const pupil = (id: string, forename: string, surname: string, gender: Pupil['gender']): Pupil => ({
  id, isamsId: `S${id}`, forename, preferred: '', surname, gender, genderSrc: 'confirmed', year: '9', form: '', house: '',
});
const ada = pupil('1', 'Ada', 'Lovelace', 'f');
const tom = pupil('2', 'Tom', 'Brindle', 'm');

const cycle = (id: string, name: string, date: string): Cycle => ({
  id, name, date, current: false, limits: { subject: { unit: 'chars', max: 900 }, tutor: { unit: 'chars', max: 1500 }, house: { unit: 'chars', max: 2000 } },
});
const summer = cycle('c1', 'Summer 2026', '2026-07-01');
const lent = cycle('c0', 'Lent 2026', '2026-03-25');
const autumn = cycle('c2', 'Michaelmas 2026', '2026-12-10');

let n = 0;
const report = (over: Partial<Report>): Report => ({
  id: `r${++n}`, cycleId: autumn.id, pupilId: ada.id, groupId: '', kind: 'subject', subject: 'History', author: '', mine: true,
  grades: {}, text: '', aiDraft: '', query: '', status: 'todo', copied: false, updatedAt: 0, ...over,
});

const data = (reports: Report[], extra: Partial<Data> = {}): Data => ({
  pupils: [ada, tom], groups: [], cycles: [autumn, summer, lent], reports, notes: [], lessons: [], samples: [], templates: [],
  settings: DEFAULT_SETTINGS,
  scales: scalesWithDefaults(reports, (extra.settings ?? DEFAULT_SETTINGS).gradeScales),
  pupilMap: new Map([ada, tom].map((p) => [p.id, p])), groupMap: new Map(),
  cycleMap: new Map([autumn, summer, lent].map((c) => [c.id, c])),
  current: autumn, go: () => {}, toast: () => {}, quickNote: () => {},
  incoming: [], takeIncoming: () => {}, restoreFile: null, setRestoreFile: () => {},
  addFiles: () => {}, learned: null, clearLearned: () => {},
  ...extra,
});

describe('subject matching across cycles', () => {
  it('treats common abbreviations as the same subject', () => {
    expect(sameSubject('Maths', 'Mathematics')).toBe(true);
    expect(sameSubject('D&T', 'Design and Technology')).toBe(true);
    expect(sameSubject('RS', 'Theology')).toBe(true);
    expect(sameSubject(' history ', 'History')).toBe(true);
    expect(sameSubject('History', 'Geography')).toBe(false);
    expect(subjectKey('Further Maths')).toBe('further mathematics');
  });
});

describe('grade direction', () => {
  it('ranks letters, descriptors, percentages and marks on their own', () => {
    expect(compareGrade('A', 'B')).toBe('up');
    expect(compareGrade('A', 'A*')).toBe('down');
    expect(compareGrade('B+', 'B')).toBe('up');
    expect(compareGrade('Excellent', 'Good')).toBe('up');
    expect(compareGrade('62%', '70%')).toBe('down');
    expect(compareGrade('21/25', '17/25')).toBe('up');
    expect(compareGrade('b', 'B')).toBe('same');
  });
  it('will not guess which way a plain number runs', () => {
    expect(gradeRank('2')).toBeNull();
    expect(compareGrade('1', '2')).toBe('changed');
    expect(compareGrade('1', '2', 'lower')).toBe('up');
    expect(compareGrade('7', '6', 'higher')).toBe('up');
    expect(compareGrade('6-', '6', 'higher')).toBe('down');
  });
  it('describes changes for the prompt, matching headings regardless of case', () => {
    const now = { Attainment: 'A', Effort: '1', Predicted: '7' };
    const before = { attainment: 'B', Effort: '2' };
    expect(describeGrades(now, before)).toBe('Attainment: A (up from B); Effort: 1 (was 2); Predicted: 7');
    expect(describeGrades(now, before, { effort: 'lower' })).toBe('Attainment: A (up from B); Effort: 1 (up from 2); Predicted: 7');
    expect(gradeChanges({ Effort: '2' }, { Effort: '2' })[0].dir).toBe('same');
  });
  it('lists only the headings graded in plain numbers', () => {
    expect(numberHeadings([{ grades: { Attainment: 'B', Effort: '2' } }, { grades: { Effort: '3', Exam: '64%' } }])).toEqual(['Effort']);
  });
  it('reads the school\'s 1 to 5 grades as 1 best unless told otherwise, and leaves other numbers alone', () => {
    const reports: { grades: Record<string, string> }[] = [
      { grades: { Attainment: 'B', Effort: '2' } },
      { grades: { attainment: '3', Preparation: '1', Predicted: '7' } },
      { grades: { Predicted: '4', Behaviour: '5' } },
    ];
    expect(scalesWithDefaults(reports, {})).toEqual({ effort: 'lower', attainment: 'lower', preparation: 'lower', behaviour: 'lower' });
    expect(scalesWithDefaults(reports, { behaviour: 'higher', predicted: 'higher' })).toMatchObject({ behaviour: 'higher', predicted: 'higher', effort: 'lower' });
    expect(compareGrade('2', '3', scalesWithDefaults(reports, {}).preparation)).toBe('up');
  });
});

describe('targets', () => {
  it('prefers a target set by hand, including none at all', () => {
    const text = 'Ada reads widely. She should practise writing to the clock.';
    expect(targetOf({ text })).toBe('She should practise writing to the clock.');
    expect(targetOf({ text, target: 'Write to time' })).toBe('Write to time');
    expect(targetOf({ text, target: '' })).toBe('');
  });

  const old = report({ cycleId: lent.id, subject: 'Mathematics', text: 'Ada must show her working.', grades: { Attainment: 'C' } });
  const last = report({ cycleId: summer.id, subject: 'Maths', text: 'Ada has improved. She should check answers against the question.', grades: { Attainment: 'B', Effort: '2' } });
  const colleague = report({ cycleId: summer.id, subject: 'Maths', mine: false, author: 'Mr X', text: 'Ada works hard. She needs to revise earlier.' });
  const gradesOnly = report({ cycleId: summer.id, subject: 'Maths', pupilId: tom.id, grades: { Attainment: 'B' } });
  const now = report({ subject: 'Mathematics', grades: { Attainment: 'A', Effort: '1' }, review: { from: last.id, target: 'She should check answers against the question.', verdict: 'partly', note: 'Checks in tests, not in prep.' } });
  const d = data([old, colleague, last, gradesOnly, now], { settings: { ...DEFAULT_SETTINGS, gradeScales: { effort: 'lower' } } });

  it('follows on from the last report in the same subject under another name, mine first', () => {
    expect(earlierReports(d, now, autumn).map((r) => r.id)).toEqual([last.id, colleague.id, old.id]);
    expect(previousReports(d, { pupilId: tom.id, kind: 'subject', subject: 'Maths' }, autumn)).toEqual([]);
    expect(earlierReports(d, { pupilId: tom.id, kind: 'subject', subject: 'Maths' }, autumn)).toEqual([gradesOnly]);
  });
  it('uses a verdict only when it was given on that same earlier report', () => {
    expect(lastTargetFor(d, now, autumn)?.review?.verdict).toBe('partly');
    expect(lastTargetFor(d, { ...now, review: { ...now.review!, from: old.id } }, autumn)?.review).toBeUndefined();
    expect(reviewOf(d, last)?.id).toBe(now.id);
  });
  it('puts the target, the verdict and the grade changes into the prompt, with names hidden', () => {
    const brief = makeBrief(d, now, autumn);
    expect(brief.target).toMatchObject({ cycle: 'Summer 2026', verdict: 'partly' });
    expect(brief.before).toEqual(last.grades);
    const { prompt } = buildPrompt({
      kind: 'subject', subject: 'Maths', cycleName: 'Michaelmas 2026', limit: autumn.limits.subject,
      voice: DEFAULT_SETTINGS.voice, fingerprint: [], exemplars: [], lessons: [], briefs: [brief], everyone: [ada, tom],
      hideWords: '', scales: d.settings.gradeScales,
    });
    expect(prompt).toContain('Grades this time (compared with Summer 2026): Attainment: A (up from B); Effort: 1 (up from 2)');
    expect(prompt).toContain('Target set in my Summer 2026 report: She should check answers against the question.');
    expect(prompt).toContain('My judgement on that target: partly met. Checks in tests, not in prep.');
    expect(prompt).toContain('<how_to_read_the_grades>');
    expect(prompt).toContain('Effort: a lower number is better, so 1 is the best.');
    expect(prompt).toContain('Earlier report by another teacher (Summer 2026)');
    expect(prompt).not.toMatch(/Ada|Lovelace|Mr X/);
  });
  it('says nothing about which way a grade runs when no scale is known', () => {
    const { prompt } = buildPrompt({
      kind: 'subject', subject: 'Maths', cycleName: 'Michaelmas 2026', limit: autumn.limits.subject,
      voice: DEFAULT_SETTINGS.voice, fingerprint: [], exemplars: [], lessons: [], briefs: [makeBrief(d, now, autumn)], everyone: [ada, tom], hideWords: '',
    });
    expect(prompt).not.toContain('<how_to_read_the_grades>');
    expect(prompt).toContain('Effort: 1 (was 2)');
  });
  it('reminds the teacher, gently, to judge last time\'s target', () => {
    const ctx = { pupil: ada, roster: [ada, tom], limit: autumn.limits.subject, kind: 'subject' as const, others: [] };
    const text = 'Ada has worked well. She should aim higher next term.';
    expect(runChecks(text, { ...ctx, unreviewedTarget: 'Check answers.' }).find((i) => i.id === 'followup')?.level).toBe('info');
    expect(runChecks(text, ctx).some((i) => i.id === 'followup')).toBe(false);
  });
});

describe('the notes behind a report', () => {
  // A later round than any above, after a cycle (Michaelmas 2026, dated 10 December) that these pupils had no house report in.
  const round = cycle('c3', 'Grade Sheet 2026 Autumn2', '2026-12-14');
  const note = (id: string, pupilId: string, date: string, context = 'House'): Note => ({ id, pupilId, date, text: `note ${id}`, context });
  const notes = [
    note('old', ada.id, '2026-06-20'),
    note('today', ada.id, '2026-12-10'),
    note('maths', ada.id, '2026-11-02', 'Maths'),
    note('tom', tom.id, '2026-05-01'),
    note('tom2', tom.id, '2026-12-10'),
  ];
  const lastHouse = report({ cycleId: summer.id, kind: 'house', subject: '', text: 'Ada has had a good year in the house.' });
  const otherSubject = report({ cycleId: autumn.id, subject: 'Maths', text: 'Ada works steadily.' });
  const withRound = (reports: Report[]) =>
    data(reports, { notes, cycles: [round, autumn, summer, lent], cycleMap: new Map([round, autumn, summer, lent].map((c) => [c.id, c])) });
  const ids = (ns: Note[]) => ns.map((n) => n.id);

  it('counts notes since the pupil\'s own last report of this kind, whatever other cycles came between', () => {
    const d = withRound([lastHouse, otherSubject]);
    expect(ids(notesFor(d, { pupilId: ada.id, kind: 'house', subject: '' }, round))).toEqual(['maths', 'today']);
  });
  it('goes by any earlier report on the pupil where there is none of this kind', () => {
    const d = withRound([report({ cycleId: summer.id, pupilId: tom.id, subject: 'Maths', grades: { Attainment: 'B' } })]);
    expect(ids(notesFor(d, { pupilId: tom.id, kind: 'house', subject: '' }, round))).toEqual(['tom2']);
  });
  it('counts every note on a pupil with no earlier report at all', () => {
    expect(ids(notesFor(withRound([]), { pupilId: tom.id, kind: 'house', subject: '' }, round))).toEqual(['tom', 'tom2']);
  });
  it('leaves house and tutor notes out of subject reports', () => {
    const d = withRound([otherSubject]);
    expect(ids(notesFor(d, { pupilId: ada.id, kind: 'subject', subject: 'Maths' }, round))).toEqual([]);
    expect(ids(notesFor(withRound([]), { pupilId: ada.id, kind: 'subject', subject: 'Maths' }, round))).toEqual(['maths']);
  });
});
