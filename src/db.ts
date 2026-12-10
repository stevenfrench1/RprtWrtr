import Dexie, { type Table } from 'dexie';
import {
  DEFAULT_LIMITS,
  DEFAULT_SETTINGS,
  type AppSettings,
  type Cycle,
  type Group,
  type IsamsTemplate,
  type Lesson,
  type Note,
  type Pupil,
  type Report,
  type Sample,
  rules,
} from './types';
import { guessDate } from './lib/isams';

class DB extends Dexie {
  pupils!: Table<Pupil, string>;
  groups!: Table<Group, string>;
  cycles!: Table<Cycle, string>;
  reports!: Table<Report, string>;
  notes!: Table<Note, string>;
  lessons!: Table<Lesson, string>;
  samples!: Table<Sample, string>;
  settings!: Table<{ key: string; value: unknown }, string>;
  templates!: Table<IsamsTemplate, string>;

  constructor() {
    super('rprtwrtr');
    this.version(1).stores({
      pupils: 'id, isamsId, surname',
      groups: 'id',
      cycles: 'id',
      reports: 'id, cycleId, pupilId, groupId',
      notes: 'id, pupilId',
      lessons: 'id',
      settings: 'key',
    });
    // iSAMS report templates, kept whole so exports can fill the original file.
    this.version(2).stores({ templates: 'id, key, cycleId' });
    // Past reports kept only as examples of the teacher's writing.
    this.version(3).stores({ samples: 'id, batch' });
  }
}

export const db = new DB();
export const uid = () => crypto.randomUUID();
export const today = () => new Date().toISOString().slice(0, 10);

export const TABLES = ['pupils', 'groups', 'cycles', 'reports', 'notes', 'lessons', 'samples', 'settings', 'templates'] as const;

export function mergeSettings(stored: unknown): AppSettings {
  const s = (stored ?? {}) as Partial<AppSettings>;
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    // Templates saved before they had minimums and options are filled in here.
    templates: (s.templates ?? DEFAULT_SETTINGS.templates).map((t) => ({ ...t, limits: rules(t.limits) })),
    voice: { ...DEFAULT_SETTINGS.voice, ...(s.voice ?? {}) },
    exportCfg: { ...DEFAULT_SETTINGS.exportCfg, ...(s.exportCfg ?? {}) },
    // 25 was the default before batches were sized to fit the reply; it now means "as many as fit".
    perPrompt: s.perPrompt === 25 || s.perPrompt == null ? 0 : s.perPrompt,
  };
}

export async function saveSettings(patch: Partial<AppSettings>) {
  const cur = mergeSettings((await db.settings.get('app'))?.value);
  await db.settings.put({ key: 'app', value: { ...cur, ...patch } });
}

export function newCycle(name: string, date = today(), current = false, limits = DEFAULT_LIMITS): Cycle {
  return { id: uid(), name, date, current, limits: rules(structuredClone(limits)) };
}

/** A cycle named on an import screen: dated from its name, and made current only if it is the first and not long past. */
export function importedCycle(name: string, first: boolean, limits?: Cycle['limits']): Cycle {
  const date = guessDate(name, today());
  const recent = Date.parse(date) >= Date.now() - 120 * 864e5;
  return newCycle(name, date, first && recent, limits);
}

export async function setCurrentCycle(id: string) {
  await db.transaction('rw', db.cycles, async () => {
    const all = await db.cycles.toArray();
    await db.cycles.bulkPut(all.map((c) => ({ ...c, current: c.id === id })));
  });
}

/**
 * Close a cycle and archive it: it stops being current, and its reports, grades and iSAMS files are kept
 * exactly as they are, read-only, as the history the next cycle's drafts, targets and progress draw on.
 */
export async function closeCycle(id: string) {
  await db.cycles.update(id, { closed: new Date().toISOString(), current: false });
}

/** Open a closed cycle again for changes. It becomes the current cycle if no other open cycle is. */
export async function reopenCycle(id: string) {
  await db.transaction('rw', db.cycles, async () => {
    const all = await db.cycles.toArray();
    const current = all.some((c) => c.id !== id && c.current && !c.closed);
    await db.cycles.bulkPut(all.map(({ closed, ...c }) => (c.id === id ? { ...c, current: !current } : { ...c, ...(closed ? { closed } : {}) })));
  });
}

export function blankReport(cycleId: string, pupilId: string, group: Group, author: string, grades: string[] = []): Report {
  return {
    id: uid(),
    cycleId,
    pupilId,
    groupId: group.id,
    kind: group.kind,
    subject: group.subject,
    author,
    mine: true,
    grades: Object.fromEntries(grades.map((g) => [g, ''])),
    text: '',
    aiDraft: '',
    query: '',
    status: 'todo',
    copied: false,
    updatedAt: Date.now(),
  };
}

/** Make sure every pupil in the set has a report of mine for this cycle, carrying the cycle's grade headings. */
export async function ensureReports(cycleId: string, group: Group, author: string, grades: string[] = []) {
  const existing = await db.reports.where('cycleId').equals(cycleId).toArray();
  const have = new Set(existing.filter((r) => r.mine && r.groupId === group.id).map((r) => r.pupilId));
  const missing = group.pupilIds.filter((id) => !have.has(id));
  if (missing.length) await db.reports.bulkAdd(missing.map((id) => blankReport(cycleId, id, group, author, grades)));
}

export async function wipeAll() {
  await Promise.all(TABLES.map((t) => db.table(t).clear()));
}
