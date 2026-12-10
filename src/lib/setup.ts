import type { Cycle, Pupil, Report } from '../types';

/** The school term a date falls in, as most independent schools name them: "Michaelmas 2026". */
export function termName(iso: string): string {
  const [y, m] = iso.split('-').map(Number);
  if (m >= 8) return `Michaelmas ${y}`;
  if (m <= 3) return `Lent ${y}`;
  return `Summer ${y}`;
}

/**
 * A cycle that only holds finished reports and is dated before today was brought in as past
 * reports; new reports should not be written into it.
 */
export function looksPast(cycle: Cycle, reports: Report[], today: string): boolean {
  const own = reports.filter((r) => r.cycleId === cycle.id);
  return cycle.date < today && own.length > 0 && own.every((r) => r.status === 'final');
}

export type SplitBy = 'one' | 'form' | 'year';

/** The distinct forms or year groups among these pupils, when every pupil has one and there are at least two. */
export function splitValues(pupils: Pupil[], by: Exclude<SplitBy, 'one'>): string[] {
  const vals = pupils.map((p) => (by === 'form' ? p.form : p.year).trim());
  if (!vals.length || vals.some((v) => !v)) return [];
  const distinct = [...new Set(vals)].sort((a, b) => a.localeCompare(b, 'en-GB', { numeric: true }));
  return distinct.length > 1 ? distinct : [];
}

/** How to put pupils into sets: all in one, or one set per form or year group. */
export function planSets(pupils: Pupil[], by: SplitBy, name: string): { name: string; pupilIds: string[] }[] {
  if (by === 'one' || !splitValues(pupils, by).length) return [{ name: name.trim(), pupilIds: pupils.map((p) => p.id) }];
  return splitValues(pupils, by).map((v) => ({
    name: by === 'year' && /^\d+$/.test(v) ? `Year ${v}` : v,
    pupilIds: pupils.filter((p) => (by === 'form' ? p.form : p.year).trim() === v).map((p) => p.id),
  }));
}
