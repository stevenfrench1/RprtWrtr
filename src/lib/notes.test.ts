import { describe, expect, it } from 'vitest';
import type { Cycle, Note, Report } from '../types';
import { notesBehind, notesFor } from './brief';

const cycle = (id: string, date: string): Cycle => ({
  id, name: id, date, current: false, limits: { subject: { unit: 'chars', max: 900 }, tutor: { unit: 'chars', max: 1500 }, house: { unit: 'chars', max: 2000 } },
});
const summer = cycle('summer', '2026-07-01');
const demo = cycle('demo', '2026-12-10');
const autumn = cycle('autumn', '2026-12-18');
const spring = cycle('spring', '2027-03-25');

let n = 0;
const report = (cycleId: string, over: Partial<Report> = {}): Report => ({
  id: `r${++n}`, cycleId, pupilId: 'zach', groupId: '', kind: 'subject', subject: 'English', author: '', mine: true,
  grades: {}, text: 'Written.', aiDraft: '', query: '', status: 'final', copied: false, updatedAt: 0, ...over,
});
const note = (date: string, text: string, over: Partial<Note> = {}): Note => ({ id: text, pupilId: 'zach', date, text, context: 'English', ...over });

const texts = (notes: Note[]) => notes.map((x) => x.text);
const TODAY = '2026-12-10';

describe('notes this term', () => {
  const cycles = [spring, autumn, demo, summer];
  const notes = [note('2026-06-20', 'before summer'), note('2026-10-05', 'october'), note(TODAY, 'today')];

  it('starts after the pupil\'s last report that has gone out', () => {
    const d = { cycles, notes, reports: [report(summer.id), report(autumn.id, { text: '', status: 'todo' })] };
    expect(texts(notesFor(d, { pupilId: 'zach', kind: 'subject' }, autumn, TODAY))).toEqual(['october', 'today']);
  });

  it('ignores an earlier cycle with nothing on the pupil, such as the demo', () => {
    const d = { cycles, notes, reports: [report(summer.id), report(demo.id, { pupilId: 'demo-pupil' }), report(demo.id, { text: '', status: 'todo' })] };
    // The demo cycle is dated today; it used to hide every note up to and including today.
    expect(texts(notesFor(d, { pupilId: 'zach', kind: 'subject' }, autumn, '2026-12-11'))).toEqual(['october', 'today']);
  });

  it('ignores an earlier cycle that has not gone out yet', () => {
    const d = { cycles, notes, reports: [report(summer.id), report(autumn.id)] };
    expect(texts(notesFor(d, { pupilId: 'zach', kind: 'subject' }, spring, TODAY))).toEqual(['october', 'today']);
    // Once it has gone out, the notes before it were its own.
    expect(texts(notesFor(d, { pupilId: 'zach', kind: 'subject' }, spring, '2026-12-19'))).toEqual([]);
  });

  it('always keeps a note added beside this cycle\'s report', () => {
    const tagged = [...notes, note(TODAY, 'added on the desk', { cycleId: spring.id })];
    const d = { cycles, notes: tagged, reports: [report(summer.id), report(autumn.id)] };
    expect(texts(notesFor(d, { pupilId: 'zach', kind: 'subject' }, spring, '2026-12-19'))).toEqual(['added on the desk']);
    expect(texts(notesFor(d, { pupilId: 'zach', kind: 'subject' }, autumn, '2026-12-19'))).toEqual(['october', 'today', 'added on the desk']);
  });

  it('keeps tutor and house notes out of subject reports', () => {
    const d = { cycles, notes: [...notes, note('2026-10-06', 'tutor', { context: 'Tutor' })], reports: [report(summer.id)] };
    expect(texts(notesFor(d, { pupilId: 'zach', kind: 'subject' }, autumn, TODAY))).toEqual(['october', 'today']);
    expect(texts(notesFor(d, { pupilId: 'zach', kind: 'tutor' }, autumn, TODAY))).toEqual(['october', 'tutor', 'today']);
  });

  it('remembers a desk note behind a finished report even when it was added after the cycle\'s date', () => {
    const late = note('2026-12-20', 'late', { cycleId: autumn.id });
    const d = { cycles, notes: [...notes, late, note('2026-12-21', 'after')], reports: [report(summer.id)], cycleMap: new Map(cycles.map((c) => [c.id, c])) };
    expect(texts(notesBehind(d, report(autumn.id)))).toEqual(['october', 'today', 'late']);
  });
});
