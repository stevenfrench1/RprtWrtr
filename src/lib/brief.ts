import type { Cycle, Group, Kind, Report } from '../types';
import type { Data } from '../ui';
import { buildPrompt, type PupilBrief } from './prompt';
import { hasGrades, sameSubject, targetOf } from './progress';
import { fingerprint, pickExemplars } from './voice';

/** What identifies a line of reports over time: the pupil, the kind of report and, for subject reports, the subject. */
export type Strand = Pick<Report, 'pupilId' | 'kind' | 'subject'> & { id?: string };

const when = (d: Data, r: Report) => d.cycleMap.get(r.cycleId)?.date ?? '';
const cycleName = (d: Data, r: Report) => (d.cycleMap.get(r.cycleId)?.name ?? '').replace(/\s*\(demo\)/, '');

/**
 * Every earlier report in this strand with something in it (text or grades), newest first.
 * Within a cycle my own report comes before a colleague's.
 */
export function earlierReports(d: Data, r: Strand, cycle: Cycle): Report[] {
  return d.reports
    .filter(
      (x) =>
        x.pupilId === r.pupilId && x.id !== r.id && x.kind === r.kind && (x.text.trim() || hasGrades(x)) &&
        (r.kind !== 'subject' || sameSubject(x.subject, r.subject)) &&
        when(d, x) < cycle.date,
    )
    .sort((a, b) => when(d, b).localeCompare(when(d, a)) || Number(b.mine) - Number(a.mine));
}

/** Earlier reports in this strand that have text, newest first. */
export function previousReports(d: Data, r: Strand, cycle: Cycle): Report[] {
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

/** This cycle's subject reports on the pupil, for tutor and housemaster reports. */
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

export function notesFor(d: Data, r: { pupilId: string; kind: Kind }, cycle: Cycle) {
  // Notes since the last cycle before this one; tutor and house notes stay out of subject reports.
  const prior = d.cycles.find((c) => c.date < cycle.date)?.date ?? '';
  return d.notes
    .filter((n) => n.pupilId === r.pupilId && n.date > prior && (r.kind !== 'subject' || !/^(tutor|house)$/i.test(n.context)))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function makeBrief(d: Data, r: Report, cycle: Cycle, withCurrent = false): PupilBrief {
  const last = lastTargetFor(d, r, cycle);
  const before = gradesBefore(d, r, cycle);
  return {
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
  const ids = new Set(batch.map((r) => r.id));
  const mine = d.reports.filter((r) => r.mine && r.status === 'final' && !ids.has(r.id));
  const exemplars = pickExemplars(mine, d.settings.voice.exemplarIds, group.kind);
  return buildPrompt({
    kind: group.kind,
    subject: group.subject,
    cycleName: cycle.name.replace(/\s*\(demo\)/, ''),
    limit: cycle.limits[group.kind],
    voice: d.settings.voice,
    fingerprint: fingerprint(mine, d.pupilMap),
    exemplars: exemplars.map((r) => ({ text: r.text, pupil: d.pupilMap.get(r.pupilId) })),
    lessons: [...d.lessons]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 8)
      .map((l) => ({ before: l.before, after: l.after, pupil: d.pupilMap.get(l.pupilId) })),
    briefs: batch.map((r) => makeBrief(d, r, cycle, withCurrent)),
    everyone: d.pupils,
    hideWords: d.settings.hideWords,
    scales: d.settings.gradeScales,
    instruction,
  });
}
