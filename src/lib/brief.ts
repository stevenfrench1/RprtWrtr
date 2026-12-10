import { currentCycle, cycleEnd, rule, type Cycle, type Group, type Report } from '../types';
import type { Data } from '../ui';
import { analyse, chosen, gridText, type SheetRow } from './grades';
import { buildPrompt, type PupilBrief } from './prompt';
import { changeWords, gradeChanges, hasGrades, sameSubject, targetOf } from './progress';
import { deName, namesByFile, pairKey, pairNotes, termOf } from './samples';
import { fingerprint, neutralise, pickExemplars, recurringPhrases, usualLength, type Writing } from './voice';

/** Everything the teacher has written that shows their voice: past reports dropped in, and reports they finished. */
export function myWriting(d: Data, skip: Set<string> = new Set()): Writing[] {
  const finished = d.reports
    .filter((r) => r.mine && r.status === 'final' && r.text.trim() && !skip.has(r.id))
    .map((r): Writing => {
      const pupil = d.pupilMap.get(r.pupilId);
      const notes = notesBehind(d, r).map((n) => n.text);
      return {
        id: r.id, raw: r.text, text: neutralise(r.text, pupil), pupil, kind: r.kind, subject: r.subject, date: d.cycleMap.get(r.cycleId)?.date ?? '', group: r.cycleId,
        ...(notes.length ? { notes } : {}),
      };
    });
  // Notes files are not writing to imitate; they go beside the reports that were written from them.
  const paired = pairNotes(d.samples);
  const names = namesByFile(d.samples);
  const past = d.samples
    .filter((s) => s.role !== 'notes')
    .map((s): Writing => {
      const notes = paired.get(s.id)?.lines;
      const text = deName(s.text, [s.name, s.alias], names.get(pairKey(s.source)));
      return {
        id: s.id, raw: text, text, kind: s.kind, subject: s.subject, date: s.date, group: s.batch,
        ...(notes?.length ? { notes } : {}),
      };
    });
  return [...finished, ...past];
}

/** What identifies a line of reports over time: the pupil, the kind of report and, for subject reports, the subject. */
export type Strand = Pick<Report, 'pupilId' | 'kind' | 'subject'> & { id?: string };

/** When a report was finished: the day its cycle ended (closed, or due). */
const when = (d: Pick<Data, 'cycleMap'>, r: Report) => {
  const c = d.cycleMap.get(r.cycleId);
  return c ? cycleEnd(c) : '';
};
const cycleName = (d: Data, r: Report) => (d.cycleMap.get(r.cycleId)?.name ?? '').replace(/\s*\(demo\)/, '');

/**
 * Every earlier report in this strand with something in it (text or grades), newest first.
 * Within a cycle my own report comes before a colleague's.
 */
export function earlierReports(d: Pick<Data, 'reports' | 'cycleMap'>, r: Strand, cycle: Cycle): Report[] {
  return d.reports
    .filter(
      (x) =>
        x.pupilId === r.pupilId && x.id !== r.id && x.kind === r.kind && (x.text.trim() || hasGrades(x)) &&
        (r.kind !== 'subject' || sameSubject(x.subject, r.subject)) &&
        when(d, x) < cycleEnd(cycle),
    )
    .sort((a, b) => when(d, b).localeCompare(when(d, a)) || Number(b.mine) - Number(a.mine));
}

/** Earlier reports in this strand that have text, newest first. */
export function previousReports(d: Pick<Data, 'reports' | 'cycleMap'>, r: Strand, cycle: Cycle): Report[] {
  return earlierReports(d, r, cycle).filter((x) => x.text.trim());
}

/** The report this one follows on from, the target it set, and the teacher's verdict on it. */
export function lastTargetFor(d: Data, r: Strand & Pick<Report, 'review'>, cycle: Cycle) {
  const prev = previousReports(d, r, cycle)[0];
  if (!prev) return undefined;
  const review = r.review?.from === prev.id ? r.review : undefined;
  return { prev, target: targetOf(prev), review, cycle: cycleName(d, prev) };
}

/** The later report that reviewed this one's target, if any. */
export const reviewOf = (d: Data, r: Report) => d.reports.find((x) => x.review?.from === r.id);

/** This cycle's subject reports on the pupil, for tutor and houseparent reports. */
export function subjectReports(d: Data, r: Pick<Report, 'pupilId' | 'cycleId'> & { id?: string }): Report[] {
  return d.reports
    .filter((x) => x.pupilId === r.pupilId && x.cycleId === r.cycleId && x.kind === 'subject' && x.id !== r.id && x.text.trim())
    .sort((a, b) => a.subject.localeCompare(b.subject));
}

/** The grades from the most recent earlier report in the strand that had any. */
export function gradesBefore(d: Data, r: Strand, cycle: Cycle) {
  const prev = earlierReports(d, r, cycle).find(hasGrades);
  return prev ? { grades: prev.grades, cycle: cycleName(d, prev) } : undefined;
}

/** The pupil's grades in every subject this cycle: colleagues' subject entries that carry grades, as pasted from iSAMS. */
export function sheetFor(d: Pick<Data, 'reports'>, pupilId: string, cycleId: string): SheetRow[] {
  return sheetReports(d, pupilId, cycleId).map((x) => ({ subject: x.subject || 'Subject', set: '', author: x.author, date: '', grades: x.grades }));
}

const sheetReports = (d: Pick<Data, 'reports'>, pupilId: string, cycleId: string) =>
  d.reports
    .filter((x) => x.pupilId === pupilId && x.cycleId === cycleId && x.kind === 'subject' && !x.mine && Object.values(x.grades).some((v) => v.trim()))
    .sort((a, b) => a.subject.localeCompare(b.subject));

/** For the grade grid: each subject whose grades moved since its last report, as "Mathematics: Attainment 2, up from 3". */
function movedSince(d: Data, r: Report, cycle: Cycle): string[] {
  return sheetReports(d, r.pupilId, r.cycleId).flatMap((x) => {
    const before = gradesBefore(d, x, cycle);
    const moved = before ? gradeChanges(x.grades, before.grades, d.scales).filter((c) => c.dir !== 'same') : [];
    return moved.length ? [`${x.subject || 'Subject'}: ${moved.map(changeWords).join(', ')}`] : [];
  });
}

/** The day the latest cycle before this one ended ('' if there is none). */
export const priorDate = (cycles: Cycle[], cycle: Cycle) => cycles.reduce((m, c) => (c.date < cycle.date && cycleEnd(c) > m ? cycleEnd(c) : m), '');

/**
 * Whether a file of notes was written for an earlier cycle than the one being written now, going by the month or
 * term in its name ("Y9 Dec2425 Notes"). Old notes sit in My voice beside the reports written from them; notes for
 * this cycle, or with no date in the name, are filed on each pupil so they go into this cycle's drafts.
 */
export function pastNotes(file: string, cycles: Cycle[]): boolean {
  const current = currentCycle(cycles);
  const when = termOf(file);
  if (!current) {
    if (!cycles.length) return true; // no cycle to file them under
    // Every cycle is closed: notes after the last one ended are for the next cycle, not yet started.
    return !!when && when <= cycles.reduce((m, c) => (cycleEnd(c) > m ? cycleEnd(c) : m), '');
  }
  if (!when) return false;
  // With no earlier cycle on file, this one is taken to have begun four months before it falls due.
  const start = priorDate(cycles, current) || new Date(Date.parse(current.date) - 120 * 864e5).toISOString().slice(0, 10);
  return when <= start;
}

export function notesFor(d: Pick<Data, 'reports' | 'cycleMap' | 'notes'>, r: Strand, cycle: Cycle) {
  // Tutor and house notes stay out of subject reports.
  const from = notesFrom(d, r, cycle);
  return d.notes
    .filter((n) => n.pupilId === r.pupilId && n.date > from && (r.kind !== 'subject' || !/^(tutor|house)$/i.test(n.context)))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The date after which a pupil's notes count towards this report: that of the cycle of their last earlier report
 * of this kind (in this subject, for a subject report), or failing that of any earlier report on them; '' if there
 * is none, when every note counts. It goes by the pupil's own reports, so a cycle they had no report in (another
 * year group's, or the demonstration set) does not hide notes written since.
 */
export function notesFrom(d: Pick<Data, 'reports' | 'cycleMap'>, r: Strand, cycle: Cycle): string {
  const last = previousReports(d, r, cycle)[0];
  if (last) return when(d, last);
  return d.reports.reduce((m, x) => {
    const w = when(d, x);
    return x.pupilId === r.pupilId && (x.text.trim() || hasGrades(x)) && w < cycleEnd(cycle) && w > m ? w : m;
  }, '');
}

/** The notes a finished report was written from: those on the pupil in its own cycle, and none after it ended. */
export function notesBehind(d: Pick<Data, 'reports' | 'cycleMap' | 'notes'>, r: Report) {
  const cycle = d.cycleMap.get(r.cycleId);
  return cycle ? notesFor(d, r, cycle).filter((n) => n.date <= cycleEnd(cycle)) : [];
}

export function makeBrief(d: Data, r: Report, cycle: Cycle, withCurrent = false): PupilBrief {
  const last = lastTargetFor(d, r, cycle);
  const before = gradesBefore(d, r, cycle);
  const sheet = r.kind === 'subject' ? [] : sheetFor(d, r.pupilId, r.cycleId);
  const a = sheet.length ? analyse(sheet) : null;
  return {
    grid: a ? { keys: a.keys, text: gridText(sheet, a.keys) } : undefined,
    headlines: a ? chosen(a, r.focus).map((h) => `${h.tone === 'strength' ? 'Strength' : 'Needs support'}: ${h.text}`) : [],
    moved: a ? movedSince(d, r, cycle) : [],
    pupil: d.pupilMap.get(r.pupilId)!,
    grades: r.grades,
    before: before?.grades,
    beforeCycle: before?.cycle,
    notes: notesFor(d, r, cycle),
    previous: previousReports(d, r, cycle)
      .slice(0, 2)
      .map((x) => ({ cycle: cycleName(d, x), text: x.text, grades: x.grades, mine: x.mine })),
    target: last?.target
      ? { cycle: last.cycle, text: last.target, mine: last.prev.mine, verdict: last.review?.verdict, note: last.review?.note }
      : undefined,
    others:
      r.kind === 'subject'
        ? []
        : subjectReports(d, r).map((x) => ({ subject: x.subject, text: x.text, grades: x.grades, before: gradesBefore(d, x, cycle)?.grades })),
    current: withCurrent ? r.text : undefined,
  };
}

export function promptFor(d: Data, cycle: Cycle, group: Group, batch: Report[], instruction: string, withCurrent = false) {
  const writing = myWriting(d, new Set(batch.map((r) => r.id)));
  const limit = cycle.limits[group.kind];
  const r = rule(limit);
  const usual = usualLength(writing, group.kind, r.unit, r.spaces);
  // Examples near the length the teacher will actually write this time.
  const aim = Math.max(r.min, Math.min(usual || Infinity, r.max * 0.85));
  const target = r.unit === 'chars' ? aim : aim * 6;
  const exemplars = pickExemplars(writing, group.kind, group.subject, Number.isFinite(target) ? target : 0);
  return buildPrompt({
    kind: group.kind,
    subject: group.subject,
    cycleName: cycle.name.replace(/\s*\(demo\)/, ''),
    limit,
    usual,
    voice: d.settings.voice,
    fingerprint: fingerprint(writing),
    habits: recurringPhrases(writing).map((p) => p.phrase),
    exemplars: exemplars.map((w) => ({ text: w.raw, pupil: w.pupil, notes: w.notes })),
    lessons: [...d.lessons]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 8)
      .map((l) => ({ before: l.before, after: l.after, pupil: d.pupilMap.get(l.pupilId) })),
    briefs: batch.map((r) => makeBrief(d, r, cycle, withCurrent)),
    everyone: d.pupils,
    hideWords: d.settings.hideWords,
    scales: d.scales,
    instruction,
  });
}
