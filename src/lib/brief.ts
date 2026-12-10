import type { Cycle, Group, Report } from '../types';
import type { Data } from '../ui';
import { buildPrompt, type PupilBrief } from './prompt';
import { fingerprint, neutralise, neutraliseName, pickExemplars, recurringPhrases, usualLength, type Writing } from './voice';

/** Everything the teacher has written that shows their voice: past reports dropped in, and reports they finished. */
export function myWriting(d: Data, skip: Set<string> = new Set()): Writing[] {
  const finished = d.reports
    .filter((r) => r.mine && r.status === 'final' && r.text.trim() && !skip.has(r.id))
    .map((r): Writing => {
      const pupil = d.pupilMap.get(r.pupilId);
      return { id: r.id, raw: r.text, text: neutralise(r.text, pupil), pupil, kind: r.kind, subject: r.subject, date: d.cycleMap.get(r.cycleId)?.date ?? '', group: r.cycleId };
    });
  const past = d.samples.map((s): Writing => ({
    id: s.id, raw: neutraliseName(s.text, s.name), text: neutraliseName(s.text, s.name), kind: s.kind, subject: s.subject, date: s.date, group: s.batch,
  }));
  return [...finished, ...past];
}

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

export function notesFor(d: Data, r: Report, cycle: Cycle) {
  // Notes since the last cycle before this one; tutor and house notes stay out of subject reports.
  const prior = d.cycles.find((c) => c.date < cycle.date)?.date ?? '';
  return d.notes
    .filter((n) => n.pupilId === r.pupilId && n.date > prior && (r.kind !== 'subject' || !/^(tutor|house)$/i.test(n.context)))
    .sort((a, b) => a.date.localeCompare(b.date));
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
  const writing = myWriting(d, new Set(batch.map((r) => r.id)));
  const limit = cycle.limits[group.kind];
  const usual = usualLength(writing, group.kind, limit.unit);
  // Examples near the length the teacher will actually write this time.
  const aim = Math.min(usual || Infinity, limit.max * 0.85);
  const target = limit.unit === 'chars' ? aim : aim * 6;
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
    exemplars: exemplars.map((w) => ({ text: w.raw, pupil: w.pupil })),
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
