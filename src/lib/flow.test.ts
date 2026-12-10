import { describe, expect, it } from 'vitest';
import type { Cycle, Group, Pupil, Report } from '../types';
import { DEFAULT_LIMITS } from '../types';
import { autoMap, combineTabs, guessCycleName, parseText, sameCycle, setFromName, toRows, type Sheet } from './isams';
import { guessKind, guessMine, guessSet, isMine, planReports, planRoster } from './importer';

const pupil = (id: string, forename: string, surname: string, isamsId = `S${id}`): Pupil => ({
  id, isamsId, forename, preferred: '', surname, gender: 'x', year: '9', form: '9B', house: '',
});
const barney = pupil('1', 'Barnaby', 'Ashcombe');
const ottilie = pupil('2', 'Ottilie', 'Farrow');
const kwame = pupil('3', 'Kwame', 'Mensah-Lyle', '');
const set9: Group = { id: 'g9', name: '9H2', kind: 'subject', subject: 'History', pupilIds: ['1', '2', '3'] };
const lent: Cycle = { id: 'c1', name: 'Lent 2027', date: '2027-03-25', current: true, limits: DEFAULT_LIMITS };
const rowsOf = (csv: string) => { const s = parseText(csv); return toRows(s, autoMap(s.headers)); };
const none = { pupils: [] as Pupil[], groups: [] as Group[], cycles: [] as Cycle[], reports: [] as Report[] };

describe('workbooks with several tabs', () => {
  const tab = (tab: string, csv: string): Sheet => ({ ...parseText(csv, 'lists.xlsx'), tab });
  it('joins same-layout tabs and keeps the tab name as the set', () => {
    const [one, ...rest] = combineTabs([
      tab('9H2', 'School ID,Forename,Surname\n1,Barnaby,Ashcombe\n'),
      tab('10A1', 'School ID,Forename,Surname\n2,Ottilie,Farrow\n'),
      tab('Notes', ''),
    ], 'lists.xlsx');
    expect(rest).toEqual([]);
    expect(one.headers).toEqual(['School ID', 'Forename', 'Surname', 'Set']);
    expect(toRows(one, autoMap(one.headers)).map((r) => `${r.forename} ${r.set}`)).toEqual(['Barnaby 9H2', 'Ottilie 10A1']);
  });
  it('keeps a tab name that is a cycle as the cycle', () => {
    const [one] = combineTabs([
      tab('Michaelmas 2025', 'School ID,Comment\n1,Good.\n'),
      tab('Lent 2026', 'School ID,Comment\n1,Better.\n'),
    ], 'r.xlsx');
    expect(one.headers.at(-1)).toBe('Report cycle');
    expect(one.rows.map((r) => r.at(-1))).toEqual(['Michaelmas 2025', 'Lent 2026']);
  });
  it('adds nothing for default tab names and splits tabs laid out differently', () => {
    expect(combineTabs([tab('Sheet1', 'A,B\n1,2\n'), tab('Sheet2', 'A,B\n3,4\n')], 'x.xlsx')[0].headers).toEqual(['A', 'B']);
    expect(combineTabs([tab('Sheet1', 'A,B\n1,2\n'), tab('Sheet2', 'C,D\n3,4\n')], 'x.xlsx').map((s) => s.name)).toEqual(['x.xlsx: Sheet1', 'x.xlsx: Sheet2']);
  });
});

describe('reading cycles and sets from names', () => {
  it('finds a cycle name in a file name or title line', () => {
    expect(guessCycleName('', '9H2_Michaelmas_2025_reports.xlsx')).toBe('Michaelmas 2025');
    expect(guessCycleName('Report export · 2025-26 Summer')).toBe('Summer 2025-26');
    expect(guessCycleName('Excellent work 2026.csv')).toBe('');
    expect(guessCycleName('class list.csv')).toBe('');
  });
  it('treats differently written names for one cycle as the same', () => {
    expect(sameCycle('Lent 2025-26', 'Lent 2026')).toBe(true);
    expect(sameCycle('lent 2027', 'Lent 2027')).toBe(true);
    expect(sameCycle('Lent 2026', 'Summer 2026')).toBe(false);
  });
  it('finds a set code in a file name', () => {
    expect(setFromName('9H2 class list.csv')).toBe('9H2');
    expect(setFromName('Year 10 10A1.xlsx')).toBe('10A1');
    expect(setFromName('21st November 2025.csv')).toBe('');
  });
  it('title lines above the headings are kept', () => {
    expect(parseText('Lent 2026 Reports\nSchool ID,Comment\n1,Good\n').title).toBe('Lent 2026 Reports');
  });
});

describe('planning an import', () => {
  const ex = { ...none, pupils: [barney, ottilie, kwame], groups: [set9], cycles: [lent] };
  it('previews a class list without changing anything on file', () => {
    const plan = planRoster(rowsOf('School ID,Forename,Surname,Set\nS1,Barnaby,Ashcombe,9H2\n,Kwame,Mensah-Lyle,9H2\nS9,Ada,Quill,9H2\nS8,Bea,Quill,10A1\n'),
      { kind: 'subject', defaultSet: '', defaultSubject: 'History' }, ex);
    expect(plan.added.map((p) => p.forename)).toEqual(['Ada', 'Bea']);
    expect(plan.sets).toEqual([
      { name: '9H2', isNew: false, joining: 1, leaving: [ottilie], size: 4 },
      { name: '10A1', isNew: true, joining: 1, leaving: [], size: 1 },
    ]);
    expect(set9.pupilIds).toEqual(['1', '2', '3']);
    expect(kwame.isamsId).toBe('');
  });
  it('can take pupils who have left off a set', () => {
    const plan = planRoster(rowsOf('School ID,Forename,Surname\nS1,Barnaby,Ashcombe\n'), { kind: 'subject', defaultSet: '9H2', defaultSubject: '', prune: true }, ex);
    expect(plan.groups[0].pupilIds).toEqual(['1']);
    expect(set9.pupilIds).toEqual(['1', '2', '3']);
  });
  it('makes tutor sets from the form column', () => {
    const plan = planRoster(rowsOf('Forename,Surname,Form\nAda,Quill,9B\nBea,Quill,9C\n'), { kind: 'tutor', defaultSet: '', defaultSubject: '' }, none);
    expect(plan.groups.map((g) => `${g.name} ${g.kind}`)).toEqual(['9B tutor', '9C tutor']);
  });
  it('puts grades into your set even without a set column, and never overwrites your text', () => {
    const mineNow: Report = { id: 'r1', cycleId: 'c1', pupilId: '1', groupId: 'g9', kind: 'subject', subject: 'History', author: '', mine: true, grades: {}, text: 'Mine.', aiDraft: '', query: '', status: 'draft', copied: false, updatedAt: 0 };
    const plan = planReports(rowsOf('School ID,Forename,Surname,Effort,Comment\nS1,Barnaby,Ashcombe,2,From file.\nS2,Ottilie,Farrow,1,\n'),
      { kind: 'subject', cycleId: 'c1', defaultSubject: '', mine: 'all', teacherName: '', defaultSet: '9H2' }, { ...ex, reports: [mineNow] });
    expect([plan.created, plan.merged, plan.kept, plan.inSets]).toEqual([1, 1, 1, 2]);
    expect(plan.reports.find((r) => r.id === 'r1')).toMatchObject({ text: 'Mine.', grades: { Effort: '2' } });
    expect(plan.reports.find((r) => r.pupilId === '2')).toMatchObject({ groupId: 'g9', status: 'todo' });
    expect(mineNow.grades).toEqual({});
  });
  it('adds a newcomer to your set for this cycle only', () => {
    const csv = 'School ID,Forename,Surname,Comment\nS9,Zed,Newman,Settled in well.\n';
    const o = { kind: 'subject' as const, defaultSubject: '', mine: 'all' as const, teacherName: '', defaultSet: '9H2' };
    const now = planReports(rowsOf(csv), { ...o, cycleId: 'c1' }, ex);
    expect(now.groups.map((g) => g.pupilIds.length)).toEqual([4]);
    expect(now.reports[0]).toMatchObject({ subject: 'History', groupId: 'g9', status: 'final' });
    const past = planReports(rowsOf(csv), { ...o, cycleId: 'c0' }, { ...ex, cycles: [lent, { ...lent, id: 'c0', name: 'Lent 2026', current: false }] });
    expect(past.groups).toEqual([]);
    expect(set9.pupilIds).toHaveLength(3);
  });
  it('lists set codes that are not yours', () => {
    const plan = planReports(rowsOf('School ID,Set,Effort\nS1,9H2/Hi,2\n'), { kind: 'subject', cycleId: 'c1', defaultSubject: '', mine: 'all', teacherName: '' }, ex);
    expect(plan.unknownSets).toEqual(['9H2/Hi']);
    expect(plan.inSets).toBe(0);
  });
});

describe('guessing the details', () => {
  const ex = { pupils: [barney, ottilie, kwame], groups: [set9] };
  it('finds the set most of the pupils are in, or one named in the file name', () => {
    expect(guessSet(rowsOf('School ID\nS1\nS2\n'), ex)).toBe('9H2');
    expect(guessSet(rowsOf('School ID\nX1\n'), ex, 'Grades 9h2 Lent.xlsx')).toBe('9H2');
    expect(guessSet(rowsOf('School ID\nX1\n'), ex, 'Grades.xlsx')).toBe('');
  });
  it('guesses the report type', () => {
    const rows = rowsOf('School ID,Forename,Surname\nS1,Barnaby,Ashcombe\n');
    expect(guessKind(rows, {}, [], 'Tutor group 9B.csv')).toBe('tutor');
    expect(guessKind(rows, {}, [], 'Larkrise House.csv')).toBe('house');
    expect(guessKind(rows, {}, [], 'Performance.csv')).toBe('subject');
    expect(guessKind(rows, { Subject: 'subject' }, [], 'Tutor.csv')).toBe('subject');
  });
  it('recognises your own reports by name or surname', () => {
    expect(isMine('Mr S French', 'Steve French')).toBe(true);
    expect(isMine('Ms Frenchay', 'Steve French')).toBe(false);
    expect(guessMine(rowsOf('School ID,Teacher,Comment\nS1,Mr S French,a\nS2,Dr Okafor,b\n'), 'Steve French')).toBe('byName');
    expect(guessMine(rowsOf('School ID,Teacher,Comment\nS2,Dr Okafor,b\n'), 'Steve French')).toBe('none');
    expect(guessMine(rowsOf('School ID,Comment\nS2,b\n'), 'Steve French')).toBe('all');
  });
});
