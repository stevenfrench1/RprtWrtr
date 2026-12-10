import { describe, expect, it } from 'vitest';
import type { Cycle, IsamsTemplate, Pupil, Report, TemplateInfo, TemplateRow, TemplateSheet } from '../types';
import { cycleFiles, downloadName, fieldsFor, fileLabel, fileParts, matchCycle, matchGroup, planExport, roundCycle, sameRound, setMembers, templateKey, yearGroup } from './templates';

// One round of houseparent reports that iSAMS splits into a cycle and a file per year group. Fictional pupils.
const info = (code: string, id: string, patch: Partial<TemplateInfo> = {}): TemplateInfo => ({
  title: 'Report Template for Alex Example', teacher: 'Alex Example', cycleName: `Grade Sheet 2026 Autumn2 ${code}`, cycleId: id,
  start: '2026-11-20', end: '2026-12-11', printing: '2026-12-15', downloaded: '2026-12-10T05:00', reportType: '9', staffCode: 'AE0001',
  stamp: `stamp-${id}`, ...patch,
});

const SHEET = 'xl/worksheets/sheet2.xml';
const row = (n: number, id: string, forename: string, surname: string): TemplateRow => ({
  row: n, isamsId: id, forename, preferred: '', surname, gender: '', house: 'Oakhurst', form: '', year: '', values: { H: '' }, pupilId: `p-${id}`,
});
const sheet = (rows: TemplateRow[], groupId = 'g'): TemplateSheet => ({
  name: '1  Oakhurst T509', path: SHEET, group: 'Oakhurst', kind: 'house', subject: '', groupId,
  fields: [{ col: 'H', title: 'House Staff Comment', role: 'comment', min: 300, max: 600, required: true, options: [], numeric: false, prompt: '', meta: [] }],
  rows,
});
const file = (code: string, id: string, rows: TemplateRow[], cycleId = 'c', loadedAt = 1): IsamsTemplate => {
  const i = info(code, id);
  return { id: `t${id}`, key: templateKey(i), fileName: `report-${id}.xlsx`, bytes: new ArrayBuffer(0), info: i, sheets: [sheet(rows)], cycleId, loadedAt };
};

const third = file('3F', '978', [row(7, 'A1', 'Toby', 'Ashdown'), row(8, 'A2', 'Felix', 'Brierley')]);
const fourth = file('4F', '979', [row(7, 'B1', 'Hugo', 'Castell'), row(8, 'B2', 'Ollie', 'Dunmore'), row(9, 'B3', 'Kit', 'Ellery')], 'c', 2);
const fifth = file('5F', '981', [row(7, 'C1', 'Rafe', 'Fenwick')], 'c', 3);

describe('one round of reports, one iSAMS file per year group', () => {
  it('reads the year group from the end of the iSAMS cycle name', () => {
    expect(yearGroup('Grade Sheet 2026 Autumn2 3F')).toEqual({ code: '3F', label: 'Third Form', base: 'Grade Sheet 2026 Autumn2', rank: 3 });
    expect(yearGroup('Grade Sheet 2026 Autumn2 4F')?.label).toBe('Fourth Form');
    expect(yearGroup('Grade Sheet 2026 Autumn2 5F')?.label).toBe('Fifth Form');
    expect(yearGroup('Summer Reports L6')).toMatchObject({ label: 'Lower Sixth', base: 'Summer Reports' });
    expect(yearGroup('Summer Reports Upper Sixth')?.label).toBe('Upper Sixth');
    expect(yearGroup('Interim Year 10')).toMatchObject({ label: 'Year 10', rank: 10 });
    expect(yearGroup('Grade Sheet 2026 Autumn2')).toBeNull();
    expect(yearGroup('Michaelmas 2026')).toBeNull();
  });

  it('knows files from the same round: same teacher and report type, names that differ only by year group', () => {
    expect(sameRound(info('3F', '978'), info('4F', '979'))).toBe(true);
    expect(sameRound(info('3F', '978'), info('3F', '978'))).toBe(false); // the same file again, not a sibling
    expect(sameRound(info('3F', '978'), info('4F', '979', { staffCode: 'ZZ0002' }))).toBe(false);
    expect(sameRound(info('3F', '978'), info('4F', '979', { reportType: '4' }))).toBe(false);
    // Names that share nothing still count when the writing window is the same.
    expect(sameRound(info('3F', '978'), info('4F', '979', { cycleName: 'House reports 4th Form' }))).toBe(true);
    expect(sameRound(info('3F', '978'), info('4F', '979', { cycleName: 'Summer 4F', start: '2027-05-01', end: '2027-06-01' }))).toBe(false);
  });

  it('offers the cycle that already holds another year group, and keeps a file in the cycle it went to before', () => {
    const cycles: Cycle[] = [
      { id: 'c', name: 'Grade Sheet 2026 Autumn2', date: '2026-12-11', current: true, limits: {} as Cycle['limits'], isamsId: '978' },
      { id: 'old', name: 'Grade Sheet 2026 Autumn2 4F', date: '2026-12-11', current: false, limits: {} as Cycle['limits'], isamsId: '979' },
    ];
    expect(roundCycle(info('4F', '979'), [third], cycles)?.id).toBe('c');
    expect(roundCycle(info('4F', '979'), [], cycles)).toBeUndefined();
    expect(matchCycle(info('4F', '979'), cycles, [])?.id).toBe('old');
    expect(matchCycle(info('4F', '979'), cycles, [{ ...fourth, cycleId: 'c' }])?.id).toBe('c');
  });

  it('puts every year group in the one set and keeps them all there', () => {
    const groups = [{ id: 'g', name: 'Oakhurst House', kind: 'house' as const, subject: '', pupilIds: [] }];
    // The set was renamed after the first file: the second still finds it through the first.
    expect(matchGroup(sheet(fourth.sheets[0].rows, ''), groups, undefined, [third])?.id).toBe('g');
    const members = setMembers(['p-B1', 'p-B2', 'p-B3'], 'c', 'g', [third, { ...fifth, cycleId: 'elsewhere' }]);
    expect(members.sort()).toEqual(['p-A1', 'p-A2', 'p-B1', 'p-B2', 'p-B3']);
    // A newer download of one file replaces its own pupils but never the other year groups'.
    expect(setMembers(['p-B1'], 'c', 'g', [third, fifth]).sort()).toEqual(['p-A1', 'p-A2', 'p-B1', 'p-C1']);
  });

  it('lists the files and the Write screen sections in year order', () => {
    expect(cycleFiles([fifth, third, fourth], 'c').map(fileLabel)).toEqual(['Third Form', 'Fourth Form', 'Fifth Form']);
    const parts = fileParts([fifth, third, fourth], 'c', 'g');
    expect(parts.map((p) => [p.label, [...p.pupilIds]])).toEqual([
      ['Third Form', ['p-A1', 'p-A2']],
      ['Fourth Form', ['p-B1', 'p-B2', 'p-B3']],
      ['Fifth Form', ['p-C1']],
    ]);
    expect(fileParts([third], 'c', 'g')).toEqual([]);
    expect(fieldsFor([third, fourth], 'c', 'g', 'p-B2')).toBe(fourth.sheets[0].fields);
  });

  it('fills each file with its own year group’s reports only', () => {
    const all = [third, fourth, fifth];
    const pupils = new Map<string, Pupil>(
      all.flatMap((t) => t.sheets[0].rows).map((r) => [r.pupilId!, { id: r.pupilId!, isamsId: r.isamsId, forename: r.forename, preferred: '', surname: r.surname, gender: 'm', year: '', form: '', house: '' }]),
    );
    const text = (who: string) => `${who} ${'has settled well into boarding life and contributes to the house. '.repeat(8)}`.slice(0, 450).trimEnd() + '.';
    const reports: Report[] = [...pupils.values()].map((p, i) => ({
      id: `r${i}`, cycleId: 'c', pupilId: p.id, groupId: 'g', kind: 'house', subject: '', author: '', mine: true, grades: {},
      text: text(p.forename), aiDraft: '', query: '', status: p.forename === 'Kit' ? 'draft' : 'final', copied: false, updatedAt: 0,
    }));
    const filled = all.map((t) => planExport(t, reports, pupils));
    expect(filled.map((p) => p.fills[0]?.cells.map((c) => `${c.ref} ${c.value.split(' ')[0]}`))).toEqual([
      ['H7 Toby', 'H8 Felix'],
      ['H7 Hugo', 'H8 Ollie'],
      ['H7 Rafe'],
    ]);
    expect(filled.map((p) => `${p.sheets[0].ready} of ${p.sheets[0].total}`)).toEqual(['2 of 2', '2 of 3', '1 of 1']);
    expect(filled[1].sheets[0].waiting).toEqual([{ who: 'Kit Ellery', what: 'comment in draft' }]);
  });

  it('names each filled file after its iSAMS cycle when there are several', () => {
    expect(downloadName(third, true)).toBe('Grade Sheet 2026 Autumn2 3F (filled).xlsx');
    expect(downloadName(third, false)).toBe('report-978 (filled).xlsx');
    expect(downloadName({ ...third, info: { ...third.info, cycleName: 'Reports 3F/4F: draft?' } }, true)).toBe('Reports 3F-4F- draft- (filled).xlsx');
  });
});
