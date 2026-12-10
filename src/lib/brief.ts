import type { Cycle, Group, Report } from '../types';
import type { Data } from '../ui';
import { buildPrompt, type PupilBrief } from './prompt';
import { fingerprint, pickExemplars } from './voice';

/** My earlier reports on this pupil, of the same kind and subject, newest first. */
export function previousReports(d: Data, r: Report, cycle: Cycle): Report[] {
  return d.reports
    .filter(
      (x) =>
        x.pupilId === r.pupilId && x.id !== r.id && x.kind === r.kind && x.text.trim() &&
        x.subject.toLowerCase() === r.subject.toLowerCase() &&
        (d.cycleMap.get(x.cycleId)?.date ?? '') < cycle.date,
    )
    .sort((a, b) => (d.cycleMap.get(b.cycleId)?.date ?? '').localeCompare(d.cycleMap.get(a.cycleId)?.date ?? ''));
}

/** This cycle's subject reports on the pupil, for tutor and housemaster reports. */
export function subjectReports(d: Data, r: Report): Report[] {
  return d.reports
    .filter((x) => x.pupilId === r.pupilId && x.cycleId === r.cycleId && x.kind === 'subject' && x.id !== r.id && x.text.trim())
    .sort((a, b) => a.subject.localeCompare(b.subject));
}

/** The date of the latest cycle before this one ('' if there is none). */
export const priorDate = (cycles: Cycle[], cycle: Cycle) => cycles.reduce((m, c) => (c.date < cycle.date && c.date > m ? c.date : m), '');

export function notesFor(d: Data, r: Report, cycle: Cycle) {
  // Notes since the last cycle before this one; tutor and house notes stay out of subject reports.
  const prior = priorDate(d.cycles, cycle);
  return d.notes
    .filter((n) => n.pupilId === r.pupilId && n.date > prior && (r.kind !== 'subject' || !/^(tutor|house)$/i.test(n.context)))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** The notes a finished report was written from: those on the pupil in its own cycle, and no later. */
export function notesBehind(d: Data, r: Report) {
  const cycle = d.cycleMap.get(r.cycleId);
  return cycle ? notesFor(d, r, cycle).filter((n) => n.date <= cycle.date) : [];
}

export function makeBrief(d: Data, r: Report, cycle: Cycle, withCurrent = false): PupilBrief {
  return {
    pupil: d.pupilMap.get(r.pupilId)!,
    grades: r.grades,
    notes: notesFor(d, r, cycle),
    previous: previousReports(d, r, cycle)
      .slice(0, 2)
      .map((x) => ({ cycle: (d.cycleMap.get(x.cycleId)?.name ?? '').replace(/\s*\(demo\)/, ''), text: x.text, grades: x.grades })),
    others: r.kind === 'subject' ? [] : subjectReports(d, r).map((x) => ({ subject: x.subject, text: x.text, grades: x.grades })),
    current: withCurrent ? r.text : undefined,
  };
}

export function promptFor(d: Data, cycle: Cycle, group: Group, batch: Report[], instruction: string, withCurrent = false) {
  const ids = new Set(batch.map((r) => r.id));
  const mine = d.reports.filter((r) => r.mine && r.status === 'final' && !ids.has(r.id));
  const exemplars = pickExemplars(mine, d.settings.voice.exemplarIds, group.kind, 4, (r) => notesBehind(d, r).length > 0);
  return buildPrompt({
    kind: group.kind,
    subject: group.subject,
    cycleName: cycle.name.replace(/\s*\(demo\)/, ''),
    limit: cycle.limits[group.kind],
    voice: d.settings.voice,
    fingerprint: fingerprint(mine, d.pupilMap),
    exemplars: exemplars.map((r) => ({ text: r.text, pupil: d.pupilMap.get(r.pupilId), notes: notesBehind(d, r).map((n) => n.text) })),
    lessons: [...d.lessons]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 8)
      .map((l) => ({ before: l.before, after: l.after, pupil: d.pupilMap.get(l.pupilId) })),
    briefs: batch.map((r) => makeBrief(d, r, cycle, withCurrent)),
    everyone: d.pupils,
    hideWords: d.settings.hideWords,
    instruction,
  });
}
