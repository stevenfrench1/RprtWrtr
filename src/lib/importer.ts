import { db, newCycle, today, uid } from '../db';
import type { Cycle, Group, Kind, Note, Pupil, Report } from '../types';
import { gradeKey, type SheetRow } from './grades';
import { guessDate, type Row } from './isams';
import { applyImportedGender, assumeIfUnset } from './names';

const key = (f: string, s: string) => `${f}|${s}`.toLowerCase();

export async function pupilIndex() {
  const pupils = await db.pupils.toArray();
  const byPupil = new Map(pupils.map((p) => [p.id, p]));
  const byId = new Map<string, Pupil>();
  const byName = new Map<string, Pupil>();
  for (const p of pupils) {
    if (p.isamsId) byId.set(p.isamsId, p);
    byName.set(key(p.forename, p.surname), p);
    if (p.preferred) byName.set(key(p.preferred, p.surname), p);
  }
  let added = 0;
  const touched = new Map<string, Pupil>();
  function resolve(r: Row): Pupil {
    // A first name alone never matches anyone: two pupils called Ottilie in different sets are different people.
    const named = r.surname.trim() ? byName.get(key(r.forename, r.surname)) : undefined;
    let p = (r.pupilId && byPupil.get(r.pupilId)) || (r.isamsId && byId.get(r.isamsId)) || named;
    if (!p) {
      p = {
        id: uid(), isamsId: r.isamsId, forename: r.forename, preferred: r.preferred, surname: r.surname,
        gender: 'x', year: r.year, form: r.form, house: r.house,
      };
      added++;
      if (p.isamsId) byId.set(p.isamsId, p);
      byPupil.set(p.id, p);
      if (p.surname) byName.set(key(p.forename, p.surname), p);
    } else {
      // Fill gaps and take fresher details; never blank something already known.
      p.isamsId ||= r.isamsId;
      p.forename ||= r.forename;
      if (!p.surname && r.surname) {
        p.surname = r.surname;
        byName.set(key(p.forename, p.surname), p);
      }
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
  return { resolve, flush: () => db.pupils.bulkPut([...touched.values()]), counts: () => ({ added, seen: touched.size }) };
}

export interface RosterOpts {
  kind: Kind;
  defaultSet: string;
  defaultSubject: string;
}

export async function importRoster(rows: Row[], o: RosterOpts) {
  const idx = await pupilIndex();
  const groups = await db.groups.toArray();
  const byName = new Map(groups.map((g) => [g.name.toLowerCase(), g]));
  const changed = new Set<Group>();
  for (const r of rows) {
    const p = idx.resolve(r);
    const name = (r.set || o.defaultSet).trim();
    if (!name) continue;
    let g = byName.get(name.toLowerCase());
    if (!g) {
      g = { id: uid(), name, kind: o.kind, subject: r.subject || o.defaultSubject, pupilIds: [] };
      byName.set(name.toLowerCase(), g);
    }
    if (!g.pupilIds.includes(p.id)) g.pupilIds.push(p.id);
    changed.add(g);
  }
  await idx.flush();
  await db.groups.bulkPut([...changed]);
  const c = idx.counts();
  return `${c.seen} pupils read (${c.added} new) into ${changed.size} set${changed.size === 1 ? '' : 's'}.`;
}

export interface ReportOpts {
  kind: Kind;
  cycleId: string; // '' = take the cycle from the mapped column
  defaultSubject: string;
  mine: 'all' | 'none' | 'byName';
  teacherName: string;
}

export async function importReports(rows: Row[], o: ReportOpts) {
  const idx = await pupilIndex();
  const cycles = await db.cycles.toArray();
  const cycleByName = new Map(cycles.map((c) => [c.name.toLowerCase(), c]));
  const newCycles: Cycle[] = [];
  const groups = await db.groups.toArray();
  const groupByName = new Map(groups.map((g) => [g.name.toLowerCase(), g]));
  const existing = await db.reports.toArray();
  const find = new Map<string, Report>();
  const rk = (c: string, p: string, kind: string, scope: string, mine: boolean) =>
    [c, p, kind, scope.toLowerCase(), mine ? 1 : 0].join('|');
  for (const r of existing) {
    find.set(rk(r.cycleId, r.pupilId, r.kind, r.subject, r.mine), r);
    if (r.groupId) find.set(rk(r.cycleId, r.pupilId, r.kind, `#${r.groupId}`, r.mine), r);
  }
  const me = o.teacherName.trim().toLowerCase();
  const out = new Map<string, Report>();
  let created = 0;
  let merged = 0;
  let skipped = 0;

  for (const r of rows) {
    let cycleId = o.cycleId;
    if (!cycleId) {
      const name = r.cycle.trim();
      if (!name) {
        skipped++;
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
    const mine =
      o.mine === 'all' ? true : o.mine === 'none' ? false : !!me && r.author.toLowerCase().includes(me);
    const subject = o.kind === 'subject' ? r.subject || o.defaultSubject : '';
    const g = r.set ? groupByName.get(r.set.toLowerCase()) : undefined;
    const hit =
      (g && find.get(rk(cycleId, p.id, o.kind, `#${g.id}`, mine))) || find.get(rk(cycleId, p.id, o.kind, subject, mine));
    if (hit) {
      hit.grades = { ...hit.grades, ...r.grades };
      // An import never overwrites something you have written in the app.
      if (r.comment && !hit.text.trim()) {
        hit.text = r.comment;
        hit.status = 'final';
      }
      hit.updatedAt = Date.now();
      out.set(hit.id, hit);
      merged++;
    } else {
      const rep: Report = {
        id: uid(), cycleId, pupilId: p.id, groupId: mine && g ? g.id : '', kind: o.kind, subject,
        author: r.author || (mine ? o.teacherName : ''), mine, grades: r.grades, text: r.comment,
        aiDraft: '', query: '', status: r.comment ? 'final' : 'todo', copied: !!r.comment, updatedAt: Date.now(),
      };
      find.set(rk(cycleId, p.id, o.kind, subject, mine), rep);
      out.set(rep.id, rep);
      created++;
    }
  }
  await idx.flush();
  if (newCycles.length) await db.cycles.bulkAdd(newCycles);
  await db.reports.bulkPut([...out.values()]);
  const c = idx.counts();
  return (
    `${created} report${created === 1 ? '' : 's'} added, ${merged} merged into existing ones` +
    (c.added ? `, ${c.added} new pupil${c.added === 1 ? '' : 's'}` : '') +
    (newCycles.length ? `, ${newCycles.length} new cycle${newCycles.length === 1 ? '' : 's'}` : '') +
    (skipped ? `; ${skipped} rows skipped for want of a cycle` : '') +
    '.'
  );
}

export interface NoteOpts {
  /** The date the notes are filed under: the date of the cycle they were written for. */
  date: string;
  /** Subject, "Tutor" or "House", as quick notes are labelled. */
  context: string;
}

/** Notes on each pupil from a document, filed against the cycle they were written for. The same note twice is kept once. */
export async function importNotes(rows: Row[], o: NoteOpts) {
  const idx = await pupilIndex();
  const have = new Set((await db.notes.toArray()).map((n) => `${n.pupilId}|${n.text.trim()}`));
  const add: Note[] = [];
  let same = 0;
  for (const r of rows) {
    const text = r.comment.trim();
    if (!text) continue;
    const p = idx.resolve(r);
    if (have.has(`${p.id}|${text}`)) {
      same++;
      continue;
    }
    have.add(`${p.id}|${text}`);
    add.push({ id: uid(), pupilId: p.id, date: o.date, text, context: o.context });
  }
  await idx.flush();
  await db.notes.bulkAdd(add);
  const c = idx.counts();
  return (
    `${add.length} note${add.length === 1 ? '' : 's'} added` +
    (c.added ? `, ${c.added} new pupil${c.added === 1 ? '' : 's'}` : '') +
    (same ? `; ${same} already there` : '') +
    '.'
  );
}

/** Colleagues' subject entries for one pupil in one cycle, where a pasted grade summary is kept. */
async function colleagueEntries(pupilId: string, cycleId: string) {
  return (await db.reports.where('cycleId').equals(cycleId).toArray()).filter((r) => r.pupilId === pupilId && r.kind === 'subject' && !r.mine);
}

/**
 * Save a pupil's grade summary from iSAMS. Each subject's grades go on that subject's entry for the
 * cycle (alongside any report text already imported), and a new paste replaces the last one.
 */
export async function saveGradeSheet(pupilId: string, cycleId: string, rows: SheetRow[]) {
  const existing = await colleagueEntries(pupilId, cycleId);
  const bySubject = new Map(existing.map((r) => [r.subject.toLowerCase(), r]));
  const keep = new Set<string>();
  const out: Report[] = [];
  for (const row of rows) {
    const hit = bySubject.get(row.subject.toLowerCase());
    if (hit) {
      // The same measure under an older heading ("Attainment Grade") gives way to the new one.
      const fresh = new Set(Object.keys(row.grades));
      const grades = Object.fromEntries(Object.entries(hit.grades).filter(([k]) => !fresh.has(gradeKey(k))));
      out.push({ ...hit, grades: { ...grades, ...row.grades }, author: hit.author || row.author, updatedAt: Date.now() });
      keep.add(hit.id);
    } else {
      const rep: Report = {
        id: uid(), cycleId, pupilId, groupId: '', kind: 'subject', subject: row.subject, author: row.author, mine: false,
        grades: { ...row.grades }, text: '', aiDraft: '', query: '', status: 'todo', copied: false, updatedAt: Date.now(),
      };
      bySubject.set(row.subject.toLowerCase(), rep);
      out.push(rep);
      keep.add(rep.id);
    }
  }
  // Subjects missing from the new paste lose their old grades; a colleague's report text is kept.
  const stale = existing.filter((r) => !keep.has(r.id));
  await db.transaction('rw', db.reports, async () => {
    await db.reports.bulkPut([...out, ...stale.filter((r) => r.text.trim()).map((r) => ({ ...r, grades: {}, updatedAt: Date.now() }))]);
    await db.reports.bulkDelete(stale.filter((r) => !r.text.trim()).map((r) => r.id));
  });
}

/** Take a pupil's grades for the cycle back out. Colleagues' report text, if any was imported, stays. */
export async function clearGradeSheet(pupilId: string, cycleId: string) {
  const existing = await colleagueEntries(pupilId, cycleId);
  await db.transaction('rw', db.reports, async () => {
    await db.reports.bulkDelete(existing.filter((r) => !r.text.trim()).map((r) => r.id));
    await db.reports.bulkPut(existing.filter((r) => r.text.trim()).map((r) => ({ ...r, grades: {}, updatedAt: Date.now() })));
  });
}
