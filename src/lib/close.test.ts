import { describe, expect, it } from 'vitest';
import { currentCycle, cycleEnd, cycleLabel, DEFAULT_LIMITS, DEFAULT_SETTINGS, rules, type Cycle, type Group, type IsamsTemplate, type Note, type Pupil, type Report } from '../types';
import type { Data } from '../ui';
import { earlierReports, notesBehind, notesFor, pastNotes } from './brief';
import { closeSummary, lastClosed, nextTerm, termNotes } from './close';
import { scalesWithDefaults } from './progress';

// Fictional pupils and sets.
const pupil = (id: string, forename: string, surname: string): Pupil => ({
  id, isamsId: `S${id}`, forename, preferred: '', surname, gender: 'f', genderSrc: 'confirmed', year: '9', form: '', house: '',
});
const ada = pupil('1', 'Ada', 'Lovelace');
const mae = pupil('2', 'Mae', 'Jemison');
const rosa = pupil('3', 'Rosa', 'Franklin');

const cycle = (id: string, date: string, over: Partial<Cycle> = {}): Cycle => ({ id, name: id, date, current: false, limits: rules(DEFAULT_LIMITS), ...over });
const group = (id: string, kind: Group['kind'], pupilIds: string[]): Group => ({ id, name: id, kind, subject: kind === 'subject' ? 'English' : '', pupilIds });

let n = 0;
const report = (over: Partial<Report>): Report => ({
  id: `r${++n}`, cycleId: 'autumn', pupilId: ada.id, groupId: '', kind: 'subject', subject: 'English', author: '', mine: true,
  grades: {}, text: '', aiDraft: '', query: '', status: 'todo', copied: false, updatedAt: 0, ...over,
});
const note = (id: string, date: string, pupilId = ada.id): Note => ({ id, pupilId, date, text: `note ${id}`, context: '' });

describe('the day a cycle ended', () => {
  it('is the day it was closed when that came before the date it was due', () => {
    expect(cycleEnd(cycle('a', '2026-12-11', { closed: '2026-12-10T09:30:00.000Z' }))).toBe('2026-12-10');
  });
  it('is the due date for an open cycle, or one closed after it was due', () => {
    expect(cycleEnd(cycle('a', '2026-12-11'))).toBe('2026-12-11');
    expect(cycleEnd(cycle('a', '2026-12-11', { closed: '2027-01-05T09:00:00.000Z' }))).toBe('2026-12-11');
  });
  it('marks a closed cycle in a list', () => {
    expect(cycleLabel(cycle('Autumn', '2026-12-11', { closed: '2026-12-10T09:30:00.000Z' }))).toBe('Autumn (closed)');
    expect(cycleLabel(cycle('Autumn', '2026-12-11'))).toBe('Autumn');
  });
});

describe('where a cycle stands before it is closed', () => {
  const autumn = cycle('autumn', '2026-12-11');
  const english = group('9En', 'subject', [ada.id, mae.id]);
  const house = group('Oakhurst', 'house', [ada.id, mae.id, rosa.id]);
  const tutor = group('9T', 'tutor', [rosa.id]);

  it('counts every report final when all are', () => {
    const reports = [
      report({ groupId: english.id, pupilId: ada.id, status: 'final', text: 'Done.' }),
      report({ groupId: english.id, pupilId: mae.id, status: 'final', text: 'Done.' }),
    ];
    const s = closeSummary(autumn, [english], reports, []);
    expect(s).toMatchObject({ final: 2, open: 0, files: [] });
    expect(s.sets[0]).toMatchObject({ total: 2, final: 2, draft: 0, todo: 0, started: true });
  });

  it('counts drafts and pupils with no report yet as open, and leaves out sets nothing was written for', () => {
    const reports = [
      report({ groupId: house.id, pupilId: ada.id, kind: 'house', status: 'final', text: 'Done.' }),
      report({ groupId: house.id, pupilId: mae.id, kind: 'house', status: 'draft', text: 'Half.' }),
      // Another cycle's report is not counted.
      report({ cycleId: 'summer', groupId: tutor.id, pupilId: rosa.id, kind: 'tutor', status: 'final', text: 'Old.' }),
    ];
    const s = closeSummary(autumn, [english, house, tutor], reports, []);
    expect(s.final).toBe(1);
    expect(s.open).toBe(2);
    expect(s.sets.find((x) => x.group.id === house.id)).toMatchObject({ total: 3, final: 1, draft: 1, todo: 1, started: true });
    expect(s.sets.filter((x) => !x.started).map((x) => x.group.id)).toEqual([english.id, tutor.id]);
  });

  it('leaves out report types the cycle does not write', () => {
    const off = cycle('autumn', '2026-12-11', { limits: rules({ ...DEFAULT_LIMITS, tutor: { ...DEFAULT_LIMITS.tutor, on: false } }) });
    expect(closeSummary(off, [english, tutor], [], []).sets.map((x) => x.kind)).toEqual(['subject']);
  });

  it('says which of its iSAMS files were downloaded filled', () => {
    const file = (id: string, over: Partial<IsamsTemplate>): IsamsTemplate => ({
      id, key: id, fileName: `${id}.xlsx`, bytes: new ArrayBuffer(0), cycleId: autumn.id, loadedAt: 1, sheets: [],
      info: { title: '', teacher: '', cycleName: `Grade Sheet 2026 Autumn2 ${id}`, cycleId: id, start: '', end: '', printing: '', downloaded: '', reportType: '', staffCode: '', stamp: '' },
      ...over,
    });
    const files = [
      file('3F', { tracked: true, sent: { at: 1, cells: {} } }),
      file('4F', { tracked: true }),
      file('5F', {}),
      file('6F', { cycleId: 'other', tracked: true }),
    ];
    expect(closeSummary(autumn, [], [], files).files.map((f) => [f.label, f.state])).toEqual([
      ['Third Form', 'sent'], ['Fourth Form', 'unsent'], ['Fifth Form', 'unknown'],
    ]);
  });
});

describe('after a cycle is closed', () => {
  const summer = cycle('summer', '2026-07-01', { closed: '2026-07-02T10:00:00.000Z' });
  // Closed a day before it was due.
  const autumn = cycle('autumn', '2026-12-11', { closed: '2026-12-10T09:30:00.000Z' });
  const lent = cycle('lent', '2027-03-20', { current: true });
  const cycles = [lent, autumn, summer];

  it('picks up no older cycle as current once the last one closes', () => {
    // A cycle of past reports from the summer, never closed, is not the one to write into after the autumn closes.
    const past = cycle('summer', '2026-07-01');
    expect(currentCycle([past, autumn])).toBeUndefined();
    expect(currentCycle([past, autumn, cycle('lent', '2027-03-20')])?.id).toBe('lent');
    expect(currentCycle([{ ...past, current: true }, autumn])?.id).toBe('summer');
    expect(currentCycle([past, cycle('autumn', '2026-12-11')])?.id).toBe('autumn');
    expect(currentCycle([past])?.id).toBe('summer');
  });

  it('finds the cycle closed most recently', () => {
    expect(lastClosed(cycles)?.id).toBe('autumn');
    expect(lastClosed([lent])).toBeUndefined();
  });

  it("counts this term's notes from the day the last cycle closed", () => {
    const notes = [note('before', '2026-12-09'), note('closing day', '2026-12-10'), note('next day', '2026-12-11'), note('january', '2027-01-08')];
    expect(termNotes(notes, cycles).map((x) => x.id)).toEqual(['next day', 'january']);
    expect(termNotes(notes, [lent]).length).toBe(4);
  });

  it('suggests the next term as the next cycle, due late in that term', () => {
    expect(nextTerm('2026-12-10')).toEqual({ name: 'Lent 2027', date: '2027-03-20' });
    expect(nextTerm('2027-03-20')).toEqual({ name: 'Summer 2027', date: '2027-07-01' });
    expect(nextTerm('2027-07-01')).toEqual({ name: 'Michaelmas 2027', date: '2027-12-10' });
  });

  const data = (reports: Report[], notes: Note[]): Data => ({
    pupils: [ada], groups: [], cycles, reports, notes, lessons: [], samples: [], templates: [],
    settings: DEFAULT_SETTINGS, scales: scalesWithDefaults(reports, {}),
    pupilMap: new Map([[ada.id, ada]]), groupMap: new Map(), cycleMap: new Map(cycles.map((c) => [c.id, c])),
    current: lent, go: () => {}, toast: () => {}, quickNote: () => {},
    incoming: [], takeIncoming: () => {}, restoreFile: null, setRestoreFile: () => {},
    addFiles: () => {}, learned: null, clearLearned: () => {},
  });
  const last = report({ cycleId: autumn.id, status: 'final', text: 'Ada reads widely. Her target is to plan her essays.' });
  const notes = [note('autumn', '2026-12-01'), note('closing day', '2026-12-10'), note('after closing', '2026-12-11'), note('lent', '2027-01-20')];

  it("gives the next cycle's drafts the notes written after the close, even before the old cycle was due", () => {
    const d = data([last], notes);
    expect(notesFor(d, { pupilId: ada.id, kind: 'subject', subject: 'English' }, lent).map((x) => x.id)).toEqual(['after closing', 'lent']);
  });

  it('keeps with the archived report only the notes written up to the close', () => {
    expect(notesBehind(data([last], notes), last).map((x) => x.id)).toEqual(['autumn', 'closing day']);
  });

  it("does not take another report in a cycle closed early for an earlier one", () => {
    const twin = report({ cycleId: autumn.id, mine: false, author: 'A colleague', text: 'Ada is a keen reader.' });
    const d = data([last, twin], []);
    expect(earlierReports(d, last, autumn).map((x) => x.id)).toEqual([]);
    expect(earlierReports(d, { pupilId: ada.id, kind: 'subject', subject: 'English' }, lent).map((x) => x.id)).toEqual([last.id, twin.id]);
  });

  it('files dropped notes for the next cycle on pupils, and older ones with the archive, when every cycle is closed', () => {
    const shut = [autumn, summer, cycle('spring', '2026-03-25')];
    expect(pastNotes('Notes Dec 2026.docx', shut)).toBe(true);
    expect(pastNotes('Notes Jan 2027.docx', shut)).toBe(false);
    expect(pastNotes('Notes.docx', shut)).toBe(false);
    expect(pastNotes('Notes.docx', [])).toBe(true);
  });

  it('goes by the open cycle, not a closed one marked current, when filing dropped notes', () => {
    // A closed cycle never stays current, but an old backup might say so.
    const stale = [{ ...autumn, current: true }, cycle('lent', '2027-03-20')];
    expect(pastNotes('Notes Dec 2026.docx', stale)).toBe(true);
    expect(pastNotes('Notes Feb 2027.docx', stale)).toBe(false);
  });
});
