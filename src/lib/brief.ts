import type { Cycle, Group, Report } from '../types';
import type { Data } from '../ui';
import { analyse, chosen, gridText, type SheetRow } from './grades';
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

/** This cycle's subject reports on the pupil, for tutor and houseparent reports. */
export function subjectReports(d: Data, r: Report): Report[] {
  return d.reports
    .filter((x) => x.pupilId === r.pupilId && x.cycleId === r.cycleId && x.kind === 'subject' && x.id !== r.id && x.text.trim())
    .sort((a, b) => a.subject.localeCompare(b.subject));
}

/** The pupil's grades in every subject this cycle: colleagues' subject entries that carry grades, as pasted from iSAMS. */
export function sheetFor(d: Pick<Data, 'reports'>, pupilId: string, cycleId: string): SheetRow[] {
  return d.reports
    .filter((x) => x.pupilId === pupilId && x.cycleId === cycleId && x.kind === 'subject' && !x.mine && Object.values(x.grades).some((v) => v.trim()))
    .sort((a, b) => a.subject.localeCompare(b.subject))
    .map((x) => ({ subject: x.subject || 'Subject', set: '', author: x.author, date: '', grades: x.grades }));
}

export function notesFor(d: Data, r: Report, cycle: Cycle) {
  // Notes since the last cycle before this one; tutor and house notes stay out of subject reports.
  const prior = d.cycles.find((c) => c.date < cycle.date)?.date ?? '';
  return d.notes
    .filter((n) => n.pupilId === r.pupilId && n.date > prior && (r.kind !== 'subject' || !/^(tutor|house)$/i.test(n.context)))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function makeBrief(d: Data, r: Report, cycle: Cycle, withCurrent = false): PupilBrief {
  const sheet = r.kind === 'subject' ? [] : sheetFor(d, r.pupilId, r.cycleId);
  const a = sheet.length ? analyse(sheet) : null;
  return {
    grid: a ? { keys: a.keys, text: gridText(sheet, a.keys) } : undefined,
    headlines: a ? chosen(a, r.focus).map((h) => `${h.tone === 'strength' ? 'Strength' : 'Needs support'}: ${h.text}`) : [],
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
    instruction,
  });
}
