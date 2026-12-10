import { db, newCycle, today, uid } from '../db';
import type { Cycle, Group, Kind, Pupil, Report } from '../types';
import { guessDate, type Row, type Target } from './isams';
import { applyImportedGender, assumeIfUnset } from './names';

/** What is already on file. Planning works on copies of it, so nothing changes until the plan is saved. */
export interface Existing {
  pupils: Pupil[];
  groups: Group[];
  cycles: Cycle[];
  reports: Report[];
}

export async function loadExisting(): Promise<Existing> {
  const [pupils, groups, cycles, reports] = await Promise.all([db.pupils.toArray(), db.groups.toArray(), db.cycles.toArray(), db.reports.toArray()]);
  return { pupils, groups, cycles, reports };
}

const key = (f: string, s: string) => `${f}|${s}`.toLowerCase();
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The set a row belongs to: its set column, or for tutor and house lists the form or house column. */
export const setOf = (r: Pick<Row, 'set' | 'form' | 'house'>, kind: Kind) =>
  (r.set || (kind === 'tutor' ? r.form : kind === 'house' ? r.house : '')).trim();

/** Whether a teacher named in a file is you: your full name, or your surname as a word ("Mr S French"). */
export function isMine(author: string, teacherName: string): boolean {
  const a = author.toLowerCase();
  const me = teacherName.trim().toLowerCase();
  if (!a || !me) return false;
  if (a.includes(me)) return true;
  const surname = me.split(/\s+/).pop() ?? '';
  return surname.length > 2 && new RegExp(`(^|[^a-z])${surname.replace(/[^a-z]/g, '.')}([^a-z]|$)`).test(a);
}

/** Matches rows to pupils on file by School ID, then by name. */
function pupilIndex(list: Pupil[]) {
  const byId = new Map<string, Pupil>();
  const byName = new Map<string, Pupil>();
  for (const orig of list) {
    const p = { ...orig };
    if (p.isamsId) byId.set(p.isamsId, p);
    byName.set(key(p.forename, p.surname), p);
    if (p.preferred) byName.set(key(p.preferred, p.surname), p);
  }
  const added: Pupil[] = [];
  const touched = new Map<string, Pupil>();
  const find = (r: Pick<Row, 'isamsId' | 'forename' | 'surname'>) =>
    (r.isamsId && byId.get(r.isamsId)) || byName.get(key(r.forename, r.surname));
  function resolve(r: Row): Pupil {
    let p = find(r);
    if (!p) {
      p = {
        id: uid(), isamsId: r.isamsId, forename: r.forename, preferred: r.preferred, surname: r.surname,
        gender: 'x', year: r.year, form: r.form, house: r.house,
      };
      added.push(p);
      if (p.isamsId) byId.set(p.isamsId, p);
      byName.set(key(p.forename, p.surname), p);
    } else {
      // Fill gaps and take fresher details; never blank something already known.
      p.isamsId ||= r.isamsId;
      if (p.isamsId) byId.set(p.isamsId, p);
      p.forename ||= r.forename;
      p.surname ||= r.surname;
      if (r.preferred) p.preferred = r.preferred;
      if (r.year) p.year = r.year;
      if (r.form) p.form = r.form;
      if (r.house) p.house = r.house;
    }
    applyImportedGender(p, r.gender, r.genderByHand);
    // No gender column: assume from the forename where that is unambiguous; otherwise leave it flagged.
    assumeIfUnset(p);
    touched.set(p.id, p);
    return p;
  }
  return { resolve, find, touched: () => [...touched.values()], added };
}

/** Which of your sets the pupils in a file mostly belong to, or a set named in the file name; '' if neither. */
export function guessSet(rows: Row[], ex: Pick<Existing, 'pupils' | 'groups'>, hint = ''): string {
  const idx = pupilIndex(ex.pupils);
  const ids = rows.map((r) => idx.find(r)?.id).filter((id): id is string => !!id);
  let best: Group | undefined;
  let bestN = 0;
  for (const g of ex.groups) {
    const n = ids.filter((id) => g.pupilIds.includes(id)).length;
    if (n > bestN) [best, bestN] = [g, n];
  }
  if (best && bestN >= Math.max(1, ids.length * 0.6)) return best.name;
  const h = hint.toLowerCase();
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return ex.groups.find((g) => g.name.length >= 2 && new RegExp(`(^|[^a-z0-9])${esc(g.name.toLowerCase())}([^a-z0-9]|$)`).test(h))?.name ?? '';
}

/** Subject, tutor or house: from a subject column, the sets the rows name, or the file name. */
export function guessKind(rows: Row[], mapping: Record<string, Target>, groups: Group[], hint = ''): Kind {
  if (Object.values(mapping).includes('subject')) return 'subject';
  const byName = new Map(groups.map((g) => [g.name.toLowerCase(), g]));
  const count: Record<Kind, number> = { subject: 0, tutor: 0, house: 0 };
  for (const r of rows) {
    const g = r.set && byName.get(r.set.toLowerCase());
    if (g) count[g.kind]++;
  }
  const top = (Object.keys(count) as Kind[]).sort((a, b) => count[b] - count[a])[0];
  if (count[top] > 0) return top;
  if (/(?<![a-z])(house|housemaster|housemistress|hsm)(?![a-z])/i.test(hint)) return 'house';
  if (/(?<![a-z])(tutor|tutees?|tutor ?group|form ?group|form tutor)(?![a-z])/i.test(hint)) return 'tutor';
  return 'subject';
}

/** Who wrote the reports in a file: all you, all colleagues, or mixed and told apart by the teacher column. */
export function guessMine(rows: Row[], teacherName: string): 'all' | 'none' | 'byName' {
  const authors = [...new Set(rows.map((r) => r.author.trim()).filter(Boolean))];
  if (!authors.length) return 'all';
  const mine = authors.filter((a) => isMine(a, teacherName));
  if (authors.length === 1) return mine.length || !teacherName.trim() ? 'all' : 'none';
  return mine.length ? 'byName' : 'none';
}

export interface RosterOpts {
  kind: Kind;
  defaultSet: string;
  defaultSubject: string;
  /** Take pupils off a set when they are not in the new list for it. Their reports are kept. */
  prune?: boolean;
}

export interface SetChange {
  name: string;
  isNew: boolean;
  joining: number;
  /** Pupils on the set now who are not in this file. */
  leaving: Pupil[];
  size: number;
}

export interface RosterPlan {
  pupils: Pupil[];
  groups: Group[];
  added: Pupil[];
  sets: SetChange[];
}

export function planRoster(rows: Row[], o: RosterOpts, ex: Pick<Existing, 'pupils' | 'groups'>): RosterPlan {
  const idx = pupilIndex(ex.pupils);
  const people = new Map(ex.pupils.map((p) => [p.id, p]));
  const byName = new Map(ex.groups.map((g) => [g.name.toLowerCase(), { ...g, pupilIds: [...g.pupilIds] }]));
  const fresh = new Set<string>();
  const joining = new Map<string, number>();
  const inFile = new Map<string, Set<string>>();
  const changed = new Set<Group>();
  for (const r of rows) {
    const p = idx.resolve(r);
    const name = setOf(r, o.kind) || o.defaultSet.trim();
    if (!name) continue;
    let g = byName.get(name.toLowerCase());
    if (!g) {
      g = { id: uid(), name, kind: o.kind, subject: r.subject || o.defaultSubject, pupilIds: [] };
      byName.set(name.toLowerCase(), g);
      fresh.add(g.id);
    }
    if (!g.pupilIds.includes(p.id)) {
      g.pupilIds.push(p.id);
      joining.set(g.id, (joining.get(g.id) ?? 0) + 1);
    }
    inFile.set(g.id, (inFile.get(g.id) ?? new Set()).add(p.id));
    changed.add(g);
  }
  const sets = [...changed].map((g) => {
    const listed = inFile.get(g.id)!;
    const leaving = g.pupilIds.filter((id) => !listed.has(id)).map((id) => people.get(id)).filter((p): p is Pupil => !!p);
    if (o.prune && leaving.length) g.pupilIds = g.pupilIds.filter((id) => listed.has(id));
    return { name: g.name, isNew: fresh.has(g.id), joining: joining.get(g.id) ?? 0, leaving, size: g.pupilIds.length };
  });
  return { pupils: idx.touched(), groups: [...changed], added: idx.added, sets };
}

export function rosterMessage(plan: RosterPlan, prune = false): string {
  const seen = plan.pupils.length;
  const left = prune ? plan.sets.reduce((n, s) => n + s.leaving.length, 0) : 0;
  return (
    `${plural(seen, 'pupil')} read (${plan.added.length} new) into ${plural(plan.sets.length, 'set')}` +
    (left ? `; ${plural(left, 'pupil')} taken off sets they have left` : '') +
    '.'
  );
}

export async function importRoster(rows: Row[], o: RosterOpts) {
  const plan = planRoster(rows, o, await loadExisting());
  await db.transaction('rw', db.pupils, db.groups, async () => {
    await db.pupils.bulkPut(plan.pupils);
    await db.groups.bulkPut(plan.groups);
  });
  return rosterMessage(plan, o.prune);
}

export interface ReportOpts {
  kind: Kind;
  cycleId: string; // '' = take the cycle from the mapped column
  defaultSubject: string;
  mine: 'all' | 'none' | 'byName';
  teacherName: string;
  /** Your set for rows with no set, or a set code that is not one of yours. */
  defaultSet?: string;
}

export interface ReportPlan {
  pupils: Pupil[];
  cycles: Cycle[];
  reports: Report[];
  /** Your sets that gain pupils, when reports for the current cycle name a pupil who is not yet in the set. */
  groups: Group[];
  added: Pupil[];
  created: number;
  merged: number;
  /** Rows whose comment was not used because you have already written that report here. */
  kept: number;
  skipped: number;
  mine: number;
  /** Rows that will sit in one of your sets, so they appear when writing and exporting. */
  inSets: number;
  /** Set codes in the file that are not among your sets. */
  unknownSets: string[];
}

export function planReports(rows: Row[], o: ReportOpts, ex: Existing): ReportPlan {
  const idx = pupilIndex(ex.pupils);
  const cycleByName = new Map(ex.cycles.map((c) => [c.name.toLowerCase(), c]));
  const newCycles: Cycle[] = [];
  const groupByName = new Map(ex.groups.map((g) => [g.name.toLowerCase(), { ...g, pupilIds: [...g.pupilIds] }]));
  const fallback = o.defaultSet ? groupByName.get(o.defaultSet.toLowerCase()) : undefined;
  const current = new Set(ex.cycles.filter((c) => c.current).map((c) => c.id));
  const joined = new Set<Group>();
  // Set codes come round again each year, so only this cycle's reports add pupils to a set.
  const join = (g: Group, pupilId: string, cycleId: string) => {
    if (!current.has(cycleId) || g.pupilIds.includes(pupilId)) return;
    g.pupilIds.push(pupilId);
    joined.add(g);
  };
  const find = new Map<string, Report>();
  const rk = (c: string, p: string, kind: string, scope: string, mine: boolean) =>
    [c, p, kind, scope.toLowerCase(), mine ? 1 : 0].join('|');
  for (const r of ex.reports) {
    find.set(rk(r.cycleId, r.pupilId, r.kind, r.subject, r.mine), r);
    if (r.groupId) find.set(rk(r.cycleId, r.pupilId, r.kind, `#${r.groupId}`, r.mine), r);
  }
  const out = new Map<string, Report>();
  const unknown = new Set<string>();
  const plan = { created: 0, merged: 0, kept: 0, skipped: 0, mine: 0, inSets: 0 };

  for (const r of rows) {
    let cycleId = o.cycleId;
    if (!cycleId) {
      const name = r.cycle.trim();
      if (!name) {
        plan.skipped++;
        continue;
      }
      let c = cycleByName.get(name.toLowerCase());
      if (!c) {
        c = newCycle(name, guessDate(name, today()));
        cycleByName.set(name.toLowerCase(), c);
        newCycles.push(c);
      }
      cycleId = c.id;
    }
    const p = idx.resolve(r);
    const mine = o.mine === 'all' ? true : o.mine === 'none' ? false : isMine(r.author, o.teacherName);
    const code = setOf(r, o.kind);
    let g = code ? groupByName.get(code.toLowerCase()) : undefined;
    if (code && !g) unknown.add(code);
    g ??= fallback;
    const subject = o.kind === 'subject' ? r.subject || o.defaultSubject || g?.subject || '' : '';
    if (mine) plan.mine++;
    const found =
      (g && find.get(rk(cycleId, p.id, o.kind, `#${g.id}`, mine))) || find.get(rk(cycleId, p.id, o.kind, subject, mine));
    if (found) {
      const hit = out.get(found.id) ?? { ...found, grades: { ...found.grades } };
      hit.grades = { ...hit.grades, ...r.grades };
      // An import never overwrites something you have written in the app.
      if (r.comment && !hit.text.trim()) {
        hit.text = r.comment;
        hit.status = 'final';
      } else if (r.comment && hit.text.trim() !== r.comment.trim()) plan.kept++;
      // A report imported before its set was known joins the set now.
      if (!hit.groupId && hit.mine && g) hit.groupId = g.id;
      if (hit.mine && g && hit.groupId === g.id) join(g, p.id, cycleId);
      hit.updatedAt = Date.now();
      out.set(hit.id, hit);
      if (hit.groupId) plan.inSets++;
      plan.merged++;
    } else {
      const rep: Report = {
        id: uid(), cycleId, pupilId: p.id, groupId: mine && g ? g.id : '', kind: o.kind, subject,
        author: r.author || (mine ? o.teacherName : ''), mine, grades: r.grades, text: r.comment,
        aiDraft: '', query: '', status: r.comment ? 'final' : 'todo', copied: !!r.comment, updatedAt: Date.now(),
      };
      find.set(rk(cycleId, p.id, o.kind, subject, mine), rep);
      if (rep.groupId && g) {
        find.set(rk(cycleId, p.id, o.kind, `#${rep.groupId}`, mine), rep);
        join(g, p.id, cycleId);
        plan.inSets++;
      }
      out.set(rep.id, rep);
      plan.created++;
    }
  }
  return {
    ...plan, pupils: idx.touched(), cycles: newCycles, reports: [...out.values()], groups: [...joined], added: idx.added, unknownSets: [...unknown],
  };
}

export function reportsMessage(plan: ReportPlan): string {
  return (
    `${plural(plan.created, 'report')} added, ${plan.merged} merged into existing ones` +
    (plan.added.length ? `, ${plural(plan.added.length, 'new pupil')}` : '') +
    (plan.cycles.length ? `, ${plural(plan.cycles.length, 'new cycle')}` : '') +
    (plan.kept ? `; ${plural(plan.kept, 'report')} you had already written kept as they were` : '') +
    (plan.skipped ? `; ${plural(plan.skipped, 'row')} skipped for want of a cycle` : '') +
    '.'
  );
}

export async function importReports(rows: Row[], o: ReportOpts) {
  const plan = planReports(rows, o, await loadExisting());
  await db.transaction('rw', [db.pupils, db.groups, db.cycles, db.reports], async () => {
    await db.pupils.bulkPut(plan.pupils);
    if (plan.groups.length) await db.groups.bulkPut(plan.groups);
    if (plan.cycles.length) await db.cycles.bulkAdd(plan.cycles);
    await db.reports.bulkPut(plan.reports);
  });
  return reportsMessage(plan);
}
