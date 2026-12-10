import { cycleEnd, KINDS, rules, type Cycle, type Group, type IsamsTemplate, type Kind, type Note, type Report } from '../types';
import { cycleFiles, fileLabel, uploadState } from './templates';

/** How far one set got in a cycle. `started` is false for a set nothing was written for in it. */
export interface SetTally {
  group: Group;
  kind: Kind;
  total: number;
  final: number;
  draft: number;
  todo: number;
  started: boolean;
}

/** One iSAMS file saved under the cycle: downloaded filled from the app, never filled, or saved before fills were recorded. */
export interface FileTally {
  id: string;
  label: string;
  state: 'sent' | 'unsent' | 'unknown';
}

export interface CloseSummary {
  sets: SetTally[];
  /** Reports marked final across the sets written this cycle. */
  final: number;
  /** Reports in those sets still in draft or not started. */
  open: number;
  files: FileTally[];
}

/**
 * Where a cycle stands before it is closed: for every set of each report type written in it, how many
 * reports are final, in draft or not started, and whether each of its iSAMS files was downloaded filled.
 */
export function closeSummary(cycle: Cycle, groups: Group[], reports: Report[], templates: IsamsTemplate[]): CloseSummary {
  const R = rules(cycle.limits);
  const sets = KINDS.filter((k) => R[k].on).flatMap((k) =>
    groups
      .filter((g) => g.kind === k)
      .map((g): SetTally => {
        const ids = new Set(g.pupilIds);
        const rs = reports.filter((r) => r.cycleId === cycle.id && r.groupId === g.id && r.mine && ids.has(r.pupilId));
        const final = rs.filter((r) => r.status === 'final').length;
        const draft = rs.filter((r) => r.status === 'draft').length;
        return { group: g, kind: k, total: ids.size, final, draft, todo: Math.max(ids.size - final - draft, 0), started: rs.length > 0 };
      }),
  );
  const written = sets.filter((s) => s.started);
  const files = cycleFiles(templates, cycle.id).map((t): FileTally => {
    const s = uploadState(t);
    return { id: t.id, label: fileLabel(t), state: s === 'spent' ? 'sent' : s === 'ready' ? 'unsent' : 'unknown' };
  });
  return {
    sets,
    final: written.reduce((n, s) => n + s.final, 0),
    open: written.reduce((n, s) => n + s.draft + s.todo, 0),
    files,
  };
}

/** The closed cycle finished most recently, if any. */
export function lastClosed(cycles: Cycle[]): Cycle | undefined {
  return cycles.filter((c) => c.closed).sort((a, b) => cycleEnd(b).localeCompare(cycleEnd(a)) || (b.closed ?? '').localeCompare(a.closed ?? ''))[0];
}

/** This term's notes: those written after the last closed cycle's reports were finished (every note if none is closed). */
export function termNotes(notes: Note[], cycles: Cycle[]): Note[] {
  const last = lastClosed(cycles);
  if (!last) return notes;
  const from = cycleEnd(last);
  return notes.filter((n) => n.date > from);
}

/**
 * The school term after the one a date falls in (Michaelmas, then Lent, then Summer), as a name for the next
 * cycle, with a due date late in that term to start from. The date matters: only reports from cycles that
 * ended before it count as earlier ones, so a new cycle left due today would find none.
 */
export function nextTerm(iso: string): { name: string; date: string } {
  const [y, m] = iso.split('-').map(Number);
  if (m >= 8) return { name: `Lent ${y + 1}`, date: `${y + 1}-03-20` };
  if (m <= 3) return { name: `Summer ${y}`, date: `${y}-07-01` };
  return { name: `Michaelmas ${y}`, date: `${y}-12-10` };
}
