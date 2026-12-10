import { blankReport, db, newCycle, uid } from '../db';
import {
  DEFAULT_LIMITS,
  gradeList,
  rule,
  type Cycle,
  type Group,
  type IsamsTemplate,
  type Kind,
  type Pupil,
  type Report,
  type Status,
  type TemplateField,
  type TemplateInfo,
  type TemplateRow,
  type TemplateSheet,
} from '../types';
import { pupilIndex } from './importer';
import { parseGender } from './isams';
import { pronounState } from './names';
import { cleanText, fillTemplate, type Fill, type FillCell, type ParsedTemplate } from './xlsxTemplate';

/** Same cycle, report type and teacher in iSAMS: a later download of it, not a different template. */
export const templateKey = (i: TemplateInfo) => [i.cycleId || i.cycleName, i.reportType, i.staffCode || i.teacher].join('|').toLowerCase();

const same = (a: string, b: string) => cleanText(a).replace(/\s+/g, ' ') === cleanText(b).replace(/\s+/g, ' ');
const key = (f: string, s: string) => `${f}|${s}`.toLowerCase();
export const rowName = (r: TemplateRow) => `${r.preferred || r.forename} ${r.surname}`.trim();

/** The cycle this iSAMS cycle was saved under: where its file went last time, else the cycle with its iSAMS ID or its name. */
export function matchCycle(info: TemplateInfo, cycles: Cycle[], templates: IsamsTemplate[] = []): Cycle | undefined {
  const k = templateKey(info);
  const prev = templates.find((t) => t.key === k && cycles.some((c) => c.id === t.cycleId));
  return (
    (prev && cycles.find((c) => c.id === prev.cycleId)) ||
    (info.cycleId && cycles.find((c) => c.isamsId === info.cycleId)) ||
    cycles.find((c) => c.name.trim().toLowerCase() === info.cycleName.trim().toLowerCase())
  );
}

// ---------- one round of reports, one file per year group ----------

const ORDINAL = ['', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth'];

export interface YearGroup {
  /** As the cycle's name writes it, e.g. "3F". */
  code: string;
  /** In words, e.g. "Third Form". */
  label: string;
  /** The cycle's name without it, e.g. "Grade Sheet 2026 Autumn2". */
  base: string;
  /** For putting year groups in order, youngest first. */
  rank: number;
}

/**
 * The year group an iSAMS report cycle is for, from the end of its name. iSAMS gives
 * each year group its own cycle and file: "Grade Sheet 2026 Autumn2 3F" is the Third Form's.
 */
export function yearGroup(cycleName: string): YearGroup | null {
  const name = cycleName.trim().replace(/\s+/g, ' ');
  const m = /^(.*?)[\s_-]*\b(([1-6])(?:st|nd|rd|th)?\s*F(?:orm)?|([LU])(?:6|VI)(?:th)?|(Lower|Upper)\s+Sixth|(?:Year|Yr|Y)\s*(\d{1,2}))$/i.exec(name);
  if (!m) return null;
  const [, base, code, form, six, sixth, year] = m;
  const upper = /^u/i.test(six ?? sixth ?? '');
  const label = form ? `${ORDINAL[Number(form)]} Form` : six || sixth ? `${upper ? 'Upper' : 'Lower'} Sixth` : `Year ${Number(year)}`;
  const rank = form ? Number(form) : six || sixth ? (upper ? 6.2 : 6.1) : Number(year);
  return { code, label, base: base.trim(), rank };
}

const who = (i: TemplateInfo) => (i.staffCode || i.teacher).trim().toLowerCase();

/**
 * Two files from the same round of reports: the same teacher and report type, for different iSAMS
 * cycles whose names differ only by year group, or that share a writing window.
 */
export function sameRound(a: TemplateInfo, b: TemplateInfo): boolean {
  if (templateKey(a) === templateKey(b) || a.reportType !== b.reportType || who(a) !== who(b)) return false;
  const ya = yearGroup(a.cycleName);
  const yb = yearGroup(b.cycleName);
  if (ya?.base && yb?.base && ya.code.toLowerCase() !== yb.code.toLowerCase() && ya.base.toLowerCase() === yb.base.toLowerCase()) return true;
  return !!a.start && !!a.end && a.start === b.start && a.end === b.end;
}

/** The cycle that already holds another year group's file from the same round, if any; the latest loaded wins. */
export function roundCycle(info: TemplateInfo, templates: IsamsTemplate[], cycles: Cycle[]): Cycle | undefined {
  const t = templates
    .filter((x) => sameRound(x.info, info) && cycles.some((c) => c.id === x.cycleId))
    .sort((a, b) => b.loadedAt - a.loadedAt)[0];
  return t && cycles.find((c) => c.id === t.cycleId);
}

/** "A", "A and B", "A, B and C". */
export const andList = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** What to call one file among several in a cycle: its year group, else its iSAMS cycle name. */
export const fileLabel = (t: Pick<IsamsTemplate, 'info' | 'fileName'>) => yearGroup(t.info.cycleName)?.label ?? (t.info.cycleName || t.fileName);
const fileRank = (t: IsamsTemplate) => yearGroup(t.info.cycleName)?.rank ?? 99;

/** The iSAMS files saved under a cycle, youngest year group first. */
export function cycleFiles(templates: IsamsTemplate[], cycleId: string): IsamsTemplate[] {
  return templates
    .filter((t) => t.cycleId === cycleId)
    .sort((a, b) => fileRank(a) - fileRank(b) || a.info.cycleName.localeCompare(b.info.cycleName, 'en-GB', { numeric: true }) || a.loadedAt - b.loadedAt);
}

export interface FilePart {
  label: string;
  pupilIds: Set<string>;
}

/**
 * When a set's pupils come from more than one iSAMS file in a cycle (one per year group),
 * which pupils each file covers, in year order. Empty when the set has one file or none.
 */
export function fileParts(templates: IsamsTemplate[], cycleId: string, groupId: string): FilePart[] {
  const parts = cycleFiles(templates, cycleId)
    .map((t) => ({
      label: fileLabel(t),
      pupilIds: new Set(t.sheets.filter((s) => s.groupId === groupId).flatMap((s) => s.rows.map((r) => r.pupilId ?? '').filter(Boolean))),
    }))
    .filter((p) => p.pupilIds.size);
  return parts.length > 1 ? parts : [];
}

/** The set a sheet belongs to: the one it was saved to last time, else the one another year group's file went to, else one with the same name and kind. */
export function matchGroup(sheet: TemplateSheet, groups: Group[], before?: IsamsTemplate, others: IsamsTemplate[] = []): Group | undefined {
  const prev = before?.sheets.find((s) => s.name === sheet.name)?.groupId;
  const sib = others.flatMap((t) => t.sheets).find((s) => s.groupId && s.kind === sheet.kind && (s.name === sheet.name || s.group.trim().toLowerCase() === sheet.group.trim().toLowerCase()))?.groupId;
  return (
    (prev && groups.find((g) => g.id === prev)) ||
    (sib && groups.find((g) => g.id === sib)) ||
    groups.find((g) => g.name.trim().toLowerCase() === sheet.group.trim().toLowerCase() && g.kind === sheet.kind) ||
    groups.find((g) => g.name.trim().toLowerCase() === sheet.group.trim().toLowerCase())
  );
}

/**
 * Who a set should hold once this sheet is saved: the sheet's pupils, plus those another year
 * group's file in the same cycle puts in the set, plus (for an older download) whoever it held.
 */
export function setMembers(sheetPupils: string[], cycleId: string, groupId: string, others: IsamsTemplate[], keep: string[] = []): string[] {
  const sib = others
    .filter((t) => t.cycleId === cycleId)
    .flatMap((t) => t.sheets.filter((s) => s.groupId === groupId).flatMap((s) => s.rows.map((r) => r.pupilId ?? '').filter(Boolean)));
  return [...new Set([...keep, ...sib, ...sheetPupils])];
}

export function findPupil(r: TemplateRow, pupils: Pupil[]): Pupil | undefined {
  return (
    (r.isamsId && pupils.find((p) => p.isamsId === r.isamsId)) ||
    pupils.find((p) => key(p.forename, p.surname) === key(r.forename, r.surname)) ||
    undefined
  );
}

export interface SheetChoice {
  groupId: string; // '' = a new set
  name: string;
  kind: Kind;
  subject: string;
}

export interface Conflict {
  id: string;
  sheet: number;
  row: number;
  field: TemplateField;
  who: string;
  app: string;
  file: string;
}

/** Where the file and the app both hold something for a pupil and they differ. Blank cells never count. */
export function findConflicts(
  parsed: ParsedTemplate,
  choices: SheetChoice[],
  cycleId: string | undefined,
  pupils: Pupil[],
  reports: Report[],
): Conflict[] {
  if (!cycleId) return [];
  const out: Conflict[] = [];
  parsed.sheets.forEach((s, si) => {
    const groupId = choices[si]?.groupId;
    if (!groupId) return;
    for (const r of s.rows) {
      const p = findPupil(r, pupils);
      const rep = p && reports.find((x) => x.mine && x.cycleId === cycleId && x.groupId === groupId && x.pupilId === p.id);
      if (!rep) continue;
      for (const f of s.fields) {
        const file = cleanText(r.values[f.col] ?? '');
        const app = f.role === 'comment' ? rep.text.trim() : (rep.grades[f.title] ?? '').trim();
        if (file && app && !same(file, app))
          out.push({ id: `${si}|${r.row}|${f.col}`, sheet: si, row: r.row, field: f, who: rowName(r), app, file });
      }
    }
  });
  return out;
}

export interface SaveChoices {
  sheets: SheetChoice[];
  pronouns: 'guess' | 'm' | 'f';
  /** Conflicts settled in the file's favour; every other conflict keeps the app's text. */
  useFile: Set<string>;
  makeCurrent: boolean;
  /**
   * The cycle to save under: an existing cycle's id, or '' for a new one. Left unset, the cycle this
   * iSAMS cycle went to before, else a new one. Another year group's file from the same round can share a cycle.
   */
  cycleId?: string;
}

/**
 * Save a template the teacher has checked: the cycle with iSAMS's length rules, the
 * pupils, a set for each sheet, a report for every pupil, anything the file already
 * held, and the file itself for the export to fill in.
 */
export async function saveTemplate(parsed: ParsedTemplate, fileName: string, bytes: ArrayBuffer, ch: SaveChoices, teacherName: string) {
  const { info } = parsed;
  const tKey = templateKey(info);
  const tables = [db.pupils, db.groups, db.cycles, db.reports, db.templates];
  return db.transaction('rw', tables, async () => {
    const stored = await db.templates.toArray();
    const before = stored.find((t) => t.key === tKey);

    // The cycle, with the template's length rules for each kind of report it carries.
    const cycles = await db.cycles.toArray();
    let cycle = ch.cycleId === undefined ? matchCycle(info, cycles, stored) : ch.cycleId ? cycles.find((c) => c.id === ch.cycleId) : undefined;
    if (ch.cycleId && !cycle) throw new Error('the cycle chosen for it no longer exists');
    // A closed cycle is archived: nothing goes into it, and nothing is moved out of it, until it is reopened.
    const sealed = cycle?.closed ? cycle : cycles.find((c) => c.id === before?.cycleId && c.closed);
    if (sealed) throw new Error(`${sealed.name} is closed and archived. Reopen it under Settings first`);
    const fresh = !cycle;
    if (!cycle) cycle = newCycle(info.cycleName || fileName, info.end || undefined, false, DEFAULT_LIMITS);
    // Other year groups' files already in this cycle: one round, written together, sent back file by file.
    const others = stored.filter((t) => t.key !== tKey && t.cycleId === cycle!.id);
    if (!others.length) cycle.isamsId = info.cycleId || cycle.isamsId;
    if (info.end && fresh) cycle.date = info.end;
    // A cycle still named after one year group's iSAMS cycle takes the name they share once a second joins it.
    const yg = yearGroup(info.cycleName);
    const ownNames = [info, ...others.map((t) => t.info)].map((i) => i.cycleName.trim().toLowerCase());
    if (yg?.base && others.some((t) => yearGroup(t.info.cycleName)?.base.toLowerCase() === yg.base.toLowerCase()) && ownNames.includes(cycle.name.trim().toLowerCase()))
      cycle.name = yg.base;
    // Saved under another cycle before: its reports come along, and that cycle goes if nothing else is left in it.
    const moveFrom = before && before.cycleId !== cycle.id && cycles.some((c) => c.id === before.cycleId) ? before.cycleId : '';
    // iSAMS counts every character, spaces included, and refuses anything outside its range, so both ends are hard.
    // Grade columns become the cycle's grade headings for that type of report.
    parsed.sheets.forEach((s, i) => {
      const kind = ch.sheets[i]?.kind ?? s.kind;
      const cur = rule(cycle!.limits[kind]);
      const f = s.fields.find((x) => x.role === 'comment');
      const grades = [...new Set([...gradeList(cur), ...s.fields.filter((x) => x.role === 'grade').map((x) => x.title)])].join(', ');
      // With other year groups' files in the cycle, every report has to fit its own file, so keep to the range they all allow.
      let min = f?.min ?? 0;
      let max = f?.max ?? 0;
      for (const o of others.flatMap((t) => t.sheets).filter((x) => x.kind === kind).map((x) => x.fields.find((y) => y.role === 'comment'))) {
        if (!o || !f) continue;
        const lo = Math.max(min, o.min);
        const hi = max && o.max ? Math.min(max, o.max) : max || o.max;
        if (!hi || lo <= hi) { min = lo; max = hi; }
      }
      const len = f && (max || min)
        ? { unit: 'chars' as const, spaces: true, min, max: max || cur.max, hard: max || cur.hard, hardMin: min > 0 }
        : {};
      cycle!.limits = { ...cycle!.limits, [kind]: rule({ ...cur, ...len, on: true, grades }) };
    });
    if (ch.makeCurrent || (moveFrom && cycles.find((c) => c.id === moveFrom)?.current)) {
      await db.cycles.bulkPut(cycles.filter((c) => c.id !== cycle!.id && c.current).map((c) => ({ ...c, current: false })));
      cycle.current = true;
    }
    await db.cycles.put(cycle);

    // Pupils, with one pronoun choice for the whole file where iSAMS gave none.
    const idx = await pupilIndex();
    const resolved = parsed.sheets.map((s) =>
      s.rows.map((r) =>
        idx.resolve({
          isamsId: r.isamsId, forename: r.forename, preferred: r.preferred, surname: r.surname,
          gender: parseGender(r.gender), year: r.year, form: r.form, house: r.house,
          set: '', subject: '', cycle: '', author: '', comment: '', grades: {},
        }),
      ),
    );
    if (ch.pronouns !== 'guess')
      for (const p of resolved.flat())
        if (pronounState(p) !== 'confirmed') {
          p.gender = ch.pronouns;
          p.genderSrc = 'confirmed';
        }
    // The file carries no year column, but its cycle's name says which year group it is for.
    if (yg) for (const p of resolved.flat()) if (!p.year?.trim()) p.year = yg.label;
    await idx.flush();
    const counts = idx.counts();

    // Keep the newest download as the file to fill: iSAMS checks the versions it carries.
    const older = !!(before && before.info.downloaded && info.downloaded && info.downloaded < before.info.downloaded);

    // A set for each sheet, holding exactly the pupils iSAMS expects reports for.
    const groups = await db.groups.toArray();
    const sheets: TemplateSheet[] = [];
    let taken = 0;
    let moved = 0;
    for (const [i, s] of parsed.sheets.entries()) {
      const c = ch.sheets[i];
      let g = c?.groupId ? groups.find((x) => x.id === c.groupId) : undefined;
      if (!g) {
        g = { id: uid(), name: c?.name.trim() || s.group, kind: c?.kind ?? s.kind, subject: c?.subject.trim() ?? s.subject, pupilIds: [] };
        groups.push(g);
      } else {
        g.kind = c.kind;
        if (c.kind === 'subject' && c.subject.trim()) g.subject = c.subject.trim();
      }
      // An older download may lack pupils added since, so it only adds to the set.
      // Other year groups' files in this cycle keep their pupils in it too.
      g.pupilIds = setMembers(resolved[i].map((p) => p.id), cycle.id, g.id, others, older ? g.pupilIds : []);
      await db.groups.put(g);

      // A report for every pupil; what the file holds fills gaps, and replaces the app's text only where chosen.
      const existing = (await db.reports.where('cycleId').equals(cycle.id).toArray()).filter((r) => r.mine && r.groupId === g!.id);
      const old = moveFrom ? (await db.reports.where('cycleId').equals(moveFrom).toArray()).filter((r) => r.mine && r.kind === g!.kind) : [];
      const reps: Report[] = [];
      for (const [j, r] of s.rows.entries()) {
        const p = resolved[i][j];
        // iSAMS can hold two reports for one pupil, so the file has a row for each: both feed the one report.
        const twin = reps.find((x) => x.pupilId === p.id);
        let rep = twin ?? existing.find((x) => x.pupilId === p.id);
        const prev = twin ? undefined : old.find((x) => x.pupilId === p.id);
        if (prev && (!rep || (!rep.text.trim() && prev.text.trim()))) {
          if (rep) await db.reports.delete(rep.id);
          rep = { ...prev, cycleId: cycle.id, groupId: g.id };
          moved++;
        }
        rep ??= blankReport(cycle.id, p.id, g, teacherName);
        for (const f of s.fields) {
          const file = cleanText(r.values[f.col] ?? '');
          const conflict = `${i}|${r.row}|${f.col}`;
          if (f.role === 'comment') {
            if (!file || same(file, rep.text)) continue;
            if (!rep.text.trim() || ch.useFile.has(conflict)) {
              rep.text = file;
              rep.status = 'draft';
              rep.copied = false;
              taken++;
            }
          } else {
            const app = rep.grades[f.title] ?? '';
            if (file && (!app.trim() || ch.useFile.has(conflict))) rep.grades = { ...rep.grades, [f.title]: file };
            else if (!(f.title in rep.grades)) rep.grades = { ...rep.grades, [f.title]: '' };
          }
        }
        rep.updatedAt = Date.now();
        if (!twin) reps.push(rep);
      }
      await db.reports.bulkPut(reps);
      sheets.push({
        ...s,
        name: s.name,
        group: g.name,
        kind: g.kind,
        subject: g.subject,
        groupId: g.id,
        rows: s.rows.map((r, j) => ({ ...r, pupilId: resolved[i][j].id })),
      });
    }

    // An older file's text has been offered above, but the newer file, with its own row layout, stays the one to fill.
    const tpl: IsamsTemplate = older
      ? { ...before!, cycleId: cycle.id }
      : {
          id: before?.id ?? uid(),
          key: tKey,
          fileName,
          bytes,
          info,
          sheets,
          cycleId: cycle.id,
          loadedAt: Date.now(),
          // The same download, or one made before the last filled copy went out, stays used up.
          ...inheritedState(before, info),
        };
    await db.templates.put(tpl);

    // The cycle it was saved under before goes once nothing is left in it but blank reports the app made.
    if (moveFrom && !stored.some((t) => t.cycleId === moveFrom && t.key !== tKey)) {
      const left = await db.reports.where('cycleId').equals(moveFrom).toArray();
      if (left.every((r) => r.mine && !r.text.trim())) {
        await db.reports.bulkDelete(left.map((r) => r.id));
        await db.cycles.delete(moveFrom);
      }
    }

    const pupilsN = new Set(resolved.flat().map((p) => p.id)).size;
    const setSizes = others.length ? (await db.groups.bulkGet(sheets.map((s) => s.groupId!))).map((g) => g?.pupilIds.length ?? 0) : [];
    const msg =
      `${pupilsN} pupil${pupilsN === 1 ? '' : 's'}${yg && others.length ? ` (${yg.label})` : ''} in ${sheets.map((s) => s.group).join(', ')}` +
      (counts.added ? ` (${counts.added} new to the app)` : '') +
      ` saved under ${cycle.name}` +
      (others.length ? ` with the ${andList([...new Set(cycleFiles(others, cycle.id).map(fileLabel))])}, ${setSizes.length === 1 ? `${setSizes[0]} in the set` : `${setSizes.join(', ')} in the sets`} now; the Export screen fills each year group’s file separately` : '') +
      (moved ? `; ${moved} report${moved === 1 ? '' : 's'} moved over from the cycle it was saved under before` : '') +
      (taken ? `; ${taken} comment${taken === 1 ? '' : 's'} from the file saved as draft${taken === 1 ? '' : 's'} to check, which the Write screen can mark final ${taken === 1 ? 'when it passes its checks' : 'together once they pass their checks'}` : '') +
      (older ? '. This file is an older download than the one already saved, so the newer one stays as the file to fill' : '') +
      '.';
    return { msg, cycleId: cycle.id, groupIds: sheets.map((s) => s.groupId!), templateId: tpl.id };
  });
}

// ---------- one download, one upload ----------

/*
 * iSAMS takes each template download once. The file carries the ID and version of every report iSAMS held
 * when it was downloaded (blank where it held none). An upload adds or updates those reports, so a second
 * upload of the same download carries versions older than iSAMS's own: iSAMS skips those rows ("Report
 * version in iSAMS(1) Is newer than spreadsheet version(0)"), and a row with no report ID can be added as a
 * second report for a pupil who already has one ("Report Identification Mismatch" when it is opened).
 * Only a fresh download from iSAMS carries the versions an upload needs, so the app fills each download once.
 */

/**
 * Whether a stored download can still be filled for upload.
 * - ready: never filled from the app, so it matches what iSAMS held when it was downloaded.
 * - spent: already downloaded filled; anything more needs a fresh download from iSAMS.
 * - unknown: saved before the app recorded filled downloads, so a filled copy may already have gone to iSAMS.
 */
export type UploadState = 'ready' | 'spent' | 'unknown';
export const uploadState = (t: Pick<IsamsTemplate, 'sent' | 'tracked'>): UploadState => (t.sent ? 'spent' : t.tracked ? 'ready' : 'unknown');

/**
 * Versions of the app before this one went live (10 December 2026, 08:12 UTC) could fill a download without
 * a record that marks it used up. A download iSAMS made after then is newer than any such fill. It must not
 * be later than that: a download made after the release and called too old would send the teacher back to
 * the used one.
 */
export const TRACKED_SINCE = Date.parse('2026-12-10T08:12:00Z');

/** When iSAMS made the file, as a time; iSAMS writes it in school time, as the teacher's browser reads it. */
const madeAt = (i: TemplateInfo) => (i.downloaded ? Date.parse(i.downloaded) : NaN);

/**
 * What a dropped download takes on from the copy of the same template already saved. The same download,
 * or one iSAMS made before the app last filled that copy, is as used up as that copy was. A download made
 * since can carry a new upload.
 */
export function inheritedState(before: Pick<IsamsTemplate, 'info' | 'sent' | 'tracked' | 'loadedAt'> | undefined, info: TemplateInfo): Pick<IsamsTemplate, 'sent' | 'tracked'> {
  if (!before) return { tracked: true };
  if (info.stamp && before.info.stamp === info.stamp) return { sent: before.sent, tracked: before.tracked };
  const made = madeAt(info);
  if (before.sent) return made > before.sent.at ? { tracked: true } : { sent: before.sent, tracked: true };
  if (!before.tracked) return made > Math.max(before.loadedAt, TRACKED_SINCE) ? { tracked: true } : {};
  return { tracked: true };
}

/**
 * Pupils whose report went into the file last downloaded filled, but who have no report in iSAMS according
 * to this newer download: either that file was never uploaded, or this download was made before it was.
 */
export function missedUpload(before: Pick<IsamsTemplate, 'sheets' | 'sent'> | undefined, parsed: { sheets: TemplateSheet[] }): string[] {
  if (!before?.sent) return [];
  const sentTo = new Set<string>();
  for (const s of before.sheets) {
    const f = s.fields.find((x) => x.role === 'comment');
    if (f) for (const r of s.rows) if (before.sent.cells[`${s.path}!${f.col}${r.row}`]) sentTo.add(r.isamsId.trim() || key(r.forename, r.surname));
  }
  const out = parsed.sheets.flatMap((s) =>
    s.rows.filter((r) => r.store !== undefined && !r.store.trim() && sentTo.has(r.isamsId.trim() || key(r.forename, r.surname))).map(rowName),
  );
  return [...new Set(out)];
}

// ---------- export ----------

export interface Waiting {
  who: string;
  what: string;
}

export interface SheetPlan {
  sheet: TemplateSheet;
  total: number;
  ready: number;
  waiting: Waiting[];
  problems: Waiting[];
  cells: (FillCell & { key: string; who: string })[];
}

/**
 * How many of a file's pupils iSAMS already held a report for when the file was downloaded,
 * from its hidden report IDs. Null for a file without them (or one saved before the app read them).
 */
export function heldInIsams(t: Pick<IsamsTemplate, 'sheets'>): { held: number; rows: number; empty: number } | null {
  const rows = t.sheets.flatMap((s) => s.rows.map((r) => ({ r, col: s.fields.find((f) => f.role === 'comment')?.col })));
  if (!rows.length || rows.every(({ r }) => r.store === undefined)) return null;
  const held = rows.filter(({ r }) => !!r.store?.trim());
  // A report iSAMS holds with no comment yet: made in iSAMS before any text reached it.
  const empty = held.filter(({ r, col }) => col && !cleanText(r.values[col] ?? '')).length;
  return { held: held.length, rows: rows.length, empty };
}

/**
 * Pupils iSAMS holds more than one report for in a sheet, a row each, with the reports' IDs. It happens when a
 * file downloaded before the reports existed is uploaded twice. The export fills every row with the same comment.
 */
export function repeatedRows(t: Pick<IsamsTemplate, 'sheets'>): { who: string; stores: string[] }[] {
  const out: { who: string; stores: string[] }[] = [];
  for (const s of t.sheets) {
    const by = new Map<string, TemplateRow[]>();
    for (const r of s.rows) {
      const k = r.isamsId.trim() || key(r.forename, r.surname);
      by.set(k, [...(by.get(k) ?? []), r]);
    }
    for (const rows of by.values())
      if (rows.length > 1) out.push({ who: rowName(rows[0]), stores: rows.map((r) => r.store?.trim() ?? '').filter(Boolean) });
  }
  return out;
}

const byId = (a: string, b: string) => (/^\d+$/.test(a) && /^\d+$/.test(b) ? Number(a) - Number(b) : a.localeCompare(b));

/**
 * The note for pupils with two reports in iSAMS. iSAMS treats the earliest as the pupil's own: opening a later
 * one shows "Report Identification Mismatch" and redirects to it. The earliest may not hold the latest text, so
 * the spares go only after an upload has given every row the same comment.
 */
export function repeatedNote(rep: { who: string; stores: string[] }[]): string {
  if (!rep.length) return '';
  const each = rep.map((x) => `${x.who}${x.stores.length ? ` (${andList([...x.stores].sort(byId))})` : ''}`);
  const spares = rep.flatMap((x) => [...x.stores].sort(byId).slice(1).map((id) => ({ id, who: x.who })));
  const one = spares.length === 1;
  return (
    `iSAMS holds more than one report for ${andList(each)}. The export gives every row the same comment, so upload the filled file first; ` +
    (spares.length
      ? `then ask your iSAMS administrator to delete the later ${one ? 'one' : 'ones'}, ${andList(spares.map((s) => (rep.length > 1 ? `${s.id} (${s.who})` : s.id)))}. ` +
        `iSAMS treats the earliest as the pupil’s report, which is why opening a later one shows “Report Identification Mismatch”.`
      : `then ask your iSAMS administrator to delete the spare ${rep.length === 1 ? 'one' : 'ones'}.`)
  );
}

const statusWord: Record<Status, string> = { todo: 'not started', draft: 'in draft', final: 'final' };

/** A grade as the template's dropdown spells it, or null if it is not one of them. */
function gradeValue(f: TemplateField, v: string): string | null {
  if (f.options.length) return f.options.find((o) => o.toLowerCase() === v.toLowerCase()) ?? null;
  if (f.numeric) {
    const n = Number(v);
    if (!Number.isFinite(n) || (f.numMin !== undefined && n < f.numMin) || (f.numMax !== undefined && n > f.numMax)) return null;
  }
  return v;
}

/**
 * What goes into each cell. A comment goes in only once its report is final and
 * within the template's length rule; otherwise the cell is left as iSAMS gave it.
 * A grade goes in whenever one is chosen and is one the template allows.
 */
export function planExport(
  t: IsamsTemplate,
  reports: Report[],
  pupils: Map<string, Pupil>,
): { sheets: SheetPlan[]; fills: Fill[]; changed: number; changedWho: string[] } {
  const plans: SheetPlan[] = t.sheets.map((s) => {
    const plan: SheetPlan = { sheet: s, total: s.rows.length, ready: 0, waiting: [], problems: [], cells: [] };
    for (const r of s.rows) {
      const who = rowName(r);
      const p = (r.pupilId && pupils.get(r.pupilId)) || [...pupils.values()].find((x) => r.isamsId && x.isamsId === r.isamsId);
      const rep = p && reports.find((x) => x.mine && x.cycleId === t.cycleId && x.groupId === s.groupId && x.pupilId === p.id);
      let done = true;
      for (const f of s.fields) {
        const ref = `${f.col}${r.row}`;
        const cell = (value: string, numeric = false) => plan.cells.push({ key: `${s.path}!${ref}`, ref, value, numeric, who });
        if (f.role === 'comment') {
          const text = cleanText(rep?.text ?? '');
          if (!rep || rep.status !== 'final' || !text) {
            done = false;
            plan.waiting.push({ who, what: `comment ${statusWord[rep && text ? rep.status : 'todo']}` });
          } else if (f.max && text.length > f.max) {
            done = false;
            plan.problems.push({ who, what: `comment is ${text.length} characters; iSAMS allows ${f.max}. Left out.` });
          } else if (f.min && text.length < f.min) {
            done = false;
            plan.problems.push({ who, what: `comment is ${text.length} characters; iSAMS needs at least ${f.min}. Left out.` });
          } else cell(text);
        } else {
          const v = (rep?.grades[f.title] ?? '').trim();
          if (!v) {
            if (f.required || f.options.length) {
              done = false;
              plan.waiting.push({ who, what: `no ${f.title}` });
            }
            continue;
          }
          const ok = gradeValue(f, v);
          if (ok === null) {
            done = false;
            plan.problems.push({ who, what: `${f.title} "${v}" is not one iSAMS accepts${f.options.length ? ` (${f.options.join(', ')})` : ''}. Left out.` });
          } else cell(ok, f.numeric);
        }
      }
      if (done) plan.ready++;
    }
    return plan;
  });
  const fills = plans.filter((p) => p.cells.length).map((p) => ({ path: p.sheet.path, cells: p.cells }));
  const sent = t.sent?.cells;
  const diff = sent ? plans.flatMap((p) => p.cells).filter((c) => sent[c.key] !== c.value) : [];
  return { sheets: plans, fills, changed: diff.length, changedWho: [...new Set(diff.map((c) => c.who))] };
}

export const filledName = (name: string) => `${name.replace(/\.xlsx?$/i, '').replace(/[\s_-]*\(?filled\)?$/i, '').trim() || 'iSAMS template'} (filled).xlsx`;

/**
 * The name to save a filled file under. Where a cycle holds one file per year group, each is named
 * after its iSAMS report cycle, so it is plain which cycle in iSAMS to upload it to.
 */
export function downloadName(t: Pick<IsamsTemplate, 'fileName' | 'info'>, several: boolean): string {
  const name = t.info.cycleName.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
  return several && name ? filledName(name) : filledName(t.fileName);
}

/**
 * Fill the template, hand it to the browser to save, and remember what went in. A download already filled,
 * or one that may have been, is never filled again: a fresh download from iSAMS is always right, while a
 * used one makes iSAMS skip every report it already holds.
 */
export async function downloadFilled(t: IsamsTemplate, plan: ReturnType<typeof planExport>, name = filledName(t.fileName)) {
  if (uploadState(t) !== 'ready')
    throw new Error('this download from iSAMS has already been filled, so iSAMS would skip its reports. Download the template from iSAMS again and drop it here');
  const out = fillTemplate(new Uint8Array(t.bytes), plan.fills);
  const blob = new Blob([out as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  await db.templates.update(t.id, { tracked: true, sent: { at: Date.now(), cells: Object.fromEntries(plan.fills.flatMap((f) => f.cells.map((c) => [`${f.path}!${c.ref}`, c.value]))) } });
}

/** The template field definitions for a set in a cycle, if the set came from a template: from the pupil's own year group's file where there are several. */
export function fieldsFor(templates: IsamsTemplate[], cycleId: string, groupId: string, pupilId = ''): TemplateField[] {
  const sheets = templates.filter((t) => t.cycleId === cycleId).flatMap((t) => t.sheets.filter((x) => x.groupId === groupId));
  return (sheets.find((s) => pupilId && s.rows.some((r) => r.pupilId === pupilId)) ?? sheets[0])?.fields ?? [];
}
