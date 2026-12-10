import { describe, expect, it } from 'vitest';
import type { Cycle, Pupil, Report } from '../types';
import { DEFAULT_LIMITS } from '../types';
import { looksPast, planSets, splitValues, termName } from './setup';

const pupil = (id: string, form: string, year: string): Pupil => ({
  id, isamsId: `S${id}`, forename: `F${id}`, preferred: '', surname: `S${id}`, gender: 'x', year, form, house: '',
});
const cycle = (id: string, date: string): Cycle => ({ id, name: id, date, current: false, limits: DEFAULT_LIMITS });
const report = (cycleId: string, status: Report['status']): Report => ({
  id: `${cycleId}-${status}-${Math.random()}`, cycleId, pupilId: '1', groupId: '', kind: 'subject', subject: 'History', author: '',
  mine: true, grades: {}, text: status === 'final' ? 'Text' : '', aiDraft: '', query: '', status, copied: false, updatedAt: 0,
});

describe('setting up to write', () => {
  it('names the term from the date', () => {
    expect(termName('2026-12-10')).toBe('Michaelmas 2026');
    expect(termName('2026-09-01')).toBe('Michaelmas 2026');
    expect(termName('2027-02-14')).toBe('Lent 2027');
    expect(termName('2027-05-20')).toBe('Summer 2027');
  });

  it('treats a dated, all-final cycle as past reports, and anything still open as current', () => {
    const past = cycle('Summer 2026', '2026-07-01');
    expect(looksPast(past, [report(past.id, 'final'), report(past.id, 'final')], '2026-12-10')).toBe(true);
    expect(looksPast(past, [report(past.id, 'final'), report(past.id, 'todo')], '2026-12-10')).toBe(false);
    expect(looksPast(past, [], '2026-12-10')).toBe(false);
    const now = cycle('Michaelmas 2026', '2026-12-10');
    expect(looksPast(now, [report(now.id, 'final')], '2026-12-10')).toBe(false);
  });

  it('offers a split only when every pupil has a value and there are at least two', () => {
    expect(splitValues([pupil('1', '10B', '10'), pupil('2', '10A', '10')], 'form')).toEqual(['10A', '10B']);
    expect(splitValues([pupil('1', '10B', '10'), pupil('2', '10A', '10')], 'year')).toEqual([]);
    expect(splitValues([pupil('1', '10B', '10'), pupil('2', '', '10')], 'form')).toEqual([]);
    expect(splitValues([pupil('1', '9A', '9'), pupil('2', '10A', '10')], 'year')).toEqual(['9', '10']);
  });

  it('puts every pupil into exactly one set', () => {
    const ps = [pupil('1', '10A', '10'), pupil('2', '10B', '10'), pupil('3', '10A', '10')];
    expect(planSets(ps, 'one', ' 10Hi1 ')).toEqual([{ name: '10Hi1', pupilIds: ['1', '2', '3'] }]);
    expect(planSets(ps, 'form', '')).toEqual([{ name: '10A', pupilIds: ['1', '3'] }, { name: '10B', pupilIds: ['2'] }]);
    // No split possible by year (all Year 10), so they stay together under the given name.
    expect(planSets(ps, 'year', 'History')).toEqual([{ name: 'History', pupilIds: ['1', '2', '3'] }]);
  });
});
