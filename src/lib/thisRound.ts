import { rules, type Cycle, type Group, type IsamsTemplate, type Note, type Pupil, type Report } from '../types';
import { measure } from './checks';
import { closeSummary, termNotes } from './close';
import { pronounState } from './names';
import { suggestions } from './siblings';

export type StepId = 'pupils' | 'pronouns' | 'siblings' | 'grades' | 'notes' | 'drafted' | 'final' | 'isams';

export interface RoundStep {
  id: StepId;
  title: string;
  /** Where things stand, in a few words with numbers. */
  detail: string;
  done: boolean;
  /** Worth doing but never holds up the round (notes). */
  optional?: boolean;
  /** The button: what it says and where it goes. A groupId opens that set on the Write screen. */
  action: string;
  route: 'pupils' | 'import' | 'write' | 'export';
  groupId?: string;
}

export interface RoundInput {
  cycle: Cycle;
  cycles: Cycle[];
  groups: Group[];
  pupils: Pupil[];
  reports: Report[];
  notes: Note[];
  templates: IsamsTemplate[];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * One reporting round from start to finish, as a short checklist with numbers: who is in it, pronouns and
 * siblings confirmed, colleagues' grades in for tutor and houseparent reports, notes, drafts, final, and the
 * iSAMS files. The first step not done (notes aside) is the next thing to do.
 */
export function roundSteps(x: RoundInput): RoundStep[] {
  const { cycle: c } = x;
  const R = rules(c.limits);
  const sets = x.groups.filter((g) => R[g.kind].on);
  const byId = new Map(x.pupils.map((p) => [p.id, p]));
  const ids = new Set(sets.flatMap((g) => g.pupilIds).filter((id) => byId.has(id)));
  const mine = [...ids].map((id) => byId.get(id)!);
  const steps: RoundStep[] = [];

  steps.push({
    id: 'pupils',
    title: 'Pupils and sets in',
    detail: ids.size ? `${plural(ids.size, 'pupil')} in ${plural(sets.length, 'set')}` : 'Drop in your class lists from iSAMS',
    done: ids.size > 0,
    action: 'Import',
    route: ids.size ? 'pupils' : 'import',
  });

  const unset = mine.filter((p) => pronounState(p) === 'unset').length;
  const assumed = mine.filter((p) => pronounState(p) === 'assumed').length;
  steps.push({
    id: 'pronouns',
    title: 'Pronouns confirmed',
    detail: unset + assumed ? [unset && `${unset} to choose`, assumed && `${assumed} assumed from the name to confirm`].filter(Boolean).join(', ') : ids.size ? 'All confirmed' : '',
    done: ids.size > 0 && unset + assumed === 0,
    action: 'Check pronouns',
    route: 'pupils',
  });

  const pairs = suggestions(x.pupils).filter(([a, b]) => ids.has(a.id) || ids.has(b.id)).length;
  steps.push({
    id: 'siblings',
    title: 'Siblings confirmed',
    detail: pairs ? `${plural(pairs, 'pair')} sharing a surname to confirm or rule out` : 'None waiting',
    done: ids.size > 0 && pairs === 0,
    action: 'Check siblings',
    route: 'pupils',
  });

  // Tutor and houseparent reports draw on colleagues' grades across every subject.
  const pastoral = new Set(sets.filter((g) => g.kind !== 'subject').flatMap((g) => g.pupilIds).filter((id) => byId.has(id)));
  if (pastoral.size) {
    const graded = new Set(
      x.reports.filter((r) => r.cycleId === c.id && !r.mine && r.kind === 'subject' && Object.values(r.grades).some((v) => v?.trim())).map((r) => r.pupilId),
    );
    const have = [...pastoral].filter((id) => graded.has(id)).length;
    steps.push({
      id: 'grades',
      title: 'Grades in for tutor and houseparent reports',
      detail: `${have} of ${plural(pastoral.size, 'pupil')} with colleagues' grades this cycle`,
      done: have === pastoral.size,
      action: 'Drop in the grade export',
      route: 'import',
    });
  }

  const noted = new Set(termNotes(x.notes, x.cycles).map((n) => n.pupilId));
  const withNotes = [...ids].filter((id) => noted.has(id)).length;
  steps.push({
    id: 'notes',
    title: 'Notes on each pupil',
    detail: `${withNotes} of ${ids.size} with a note this term; one specific moment makes a draft`,
    done: ids.size > 0 && withNotes === ids.size,
    optional: true,
    action: 'Add notes',
    route: 'write',
    groupId: sets.find((g) => g.pupilIds.some((id) => byId.has(id) && !noted.has(id)))?.id,
  });

  const sum = closeSummary(c, x.groups, x.reports, x.templates);
  const total = sum.sets.reduce((n, s) => n + s.total, 0);
  const written = sum.sets.reduce((n, s) => n + s.final + s.draft, 0);
  steps.push({
    id: 'drafted',
    title: 'Drafted',
    detail: `${written} of ${total} drafted`,
    done: total > 0 && written >= total,
    action: 'Draft',
    route: 'write',
    groupId: sum.sets.find((s) => s.todo > 0)?.group.id,
  });

  const drafts = x.reports.filter((r) => r.cycleId === c.id && r.mine && r.status === 'draft' && r.text.trim() && sets.some((g) => g.id === r.groupId));
  const off = drafts.filter((r) => ['short', 'over'].includes(measure(r.text.trim(), R[r.kind]).state)).length;
  const final = sum.sets.reduce((n, s) => n + s.final, 0);
  steps.push({
    id: 'final',
    title: 'Checked and final',
    detail: `${final} of ${total} final${off ? `; ${plural(off, 'draft')} outside the length band` : ''}`,
    done: total > 0 && final >= total,
    action: off ? 'Fix length' : 'Check and finish',
    route: 'write',
    groupId: sum.sets.find((s) => s.draft > 0)?.group.id ?? sum.sets.find((s) => s.final < s.total)?.group.id,
  });

  const sent = sum.files.filter((f) => f.state === 'sent').length;
  steps.push({
    id: 'isams',
    title: 'Into iSAMS',
    detail: sum.files.length ? `${sent} of ${plural(sum.files.length, 'file')} downloaded filled` : 'Drop each iSAMS upload template in, then download it filled',
    done: sum.files.length > 0 && sent === sum.files.length && final >= total,
    action: 'Export',
    route: 'export',
  });

  return steps;
}

/** The next thing to do: the first step not done, notes aside. */
export const nextStep = (steps: RoundStep[]) => steps.find((s) => !s.done && !s.optional);

