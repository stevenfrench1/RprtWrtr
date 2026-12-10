/** The three reports written each cycle. 'subject' is the English Teacher report (and colleagues' subject reports on import). */
export type Kind = 'subject' | 'tutor' | 'house';
export const KINDS: Kind[] = ['subject', 'tutor', 'house'];
export const KIND_LABEL: Record<Kind, string> = {
  subject: 'English Teacher',
  tutor: 'Tutor',
  house: 'Houseparent',
};

export type Gender = 'm' | 'f' | 'x';

export interface Pupil {
  id: string;
  isamsId: string;
  forename: string;
  preferred: string;
  surname: string;
  gender: Gender;
  /** Where the pronouns came from: the iSAMS file, the teacher, or an assumption from the name. */
  genderSrc?: 'file' | 'confirmed' | 'assumed';
  year: string;
  form: string;
  house: string;
  /** Pupils confirmed by hand as this pupil's brothers or sisters (kept on both). Their reports must read very differently. */
  siblings?: string[];
  /** Pupils sharing the surname whom the teacher said are not siblings, so they are not suggested again. */
  notSiblings?: string[];
}

export interface Group {
  id: string;
  name: string;
  kind: Kind;
  subject: string;
  pupilIds: string[];
}

/**
 * How one type of report is set up for a cycle: its length and what else it must have.
 * Only unit and max were stored before templates had more options, so every other field is optional;
 * read a Limit through rule() to get the filled-in version.
 */
export interface Limit {
  unit: 'chars' | 'words';
  /** Kept equal to the hard limit now that length is one number; older cycles may have it lower. */
  max: number;
  /** A floor above 90% of the hard limit, if a template asks for one; below the floor is red. 0 means none. */
  min?: number;
  /** Whether going under the minimum blocks marking final, as when an iSAMS template requires a minimum length. Defaults to false. */
  hardMin?: boolean;
  /** The absolute cut-off, what iSAMS will take. Past it a report cannot be marked final. Defaults to max. */
  hard?: number;
  /** Whether spaces count towards a character limit. Defaults to true. */
  spaces?: boolean;
  /** Whether this type of report is written in the cycle at all. Defaults to true. */
  on?: boolean;
  /** Whether each report must have a target or next step: not checked, flagged amber if missing, or required (red). */
  target?: 'off' | 'warn' | 'required';
  /** Whether a report may run to more than one paragraph. Defaults to false. */
  paragraphs?: boolean;
  /** Grade headings every report of this type carries this cycle, comma-separated, e.g. "Attainment, Effort". */
  grades?: string;
  /** Anything else the drafts should do this cycle; added to the drafting prompt and shown while writing. */
  guidance?: string;
}

export type Rule = Required<Limit>;

const whole = (v: unknown, fallback: number) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Math.round(Number(v)) : fallback);

/** A Limit with every option filled in and the numbers made consistent (minimum ≤ maximum ≤ hard maximum). */
export function rule(l?: Partial<Limit>): Rule {
  // With no maximum given, the hard limit is the maximum: length is set as one number now.
  const max = Math.max(1, whole(l?.max, whole(l?.hard, 900)));
  return {
    unit: l?.unit === 'words' ? 'words' : 'chars',
    max,
    min: Math.min(max, Math.max(0, whole(l?.min, 0))),
    hardMin: l?.hardMin ?? false,
    hard: Math.max(max, whole(l?.hard, max)),
    spaces: l?.spaces ?? true,
    on: l?.on ?? true,
    target: l?.target === 'off' || l?.target === 'required' ? l.target : 'warn',
    paragraphs: l?.paragraphs ?? false,
    grades: l?.grades ?? '',
    guidance: l?.guidance ?? '',
  };
}

export const rules = (limits?: Partial<Record<Kind, Limit>>): Record<Kind, Rule> => ({
  subject: rule(limits?.subject),
  tutor: rule(limits?.tutor),
  house: rule(limits?.house),
});

export const gradeList = (r: Pick<Rule, 'grades'>) => [...new Set(r.grades.split(/[,;\n]/).map((g) => g.trim()).filter(Boolean))];

const num = (n: number) => n.toLocaleString('en-GB');

/**
 * The first law: every report lands within 10% of the hard limit, so it uses the space iSAMS gives.
 * The band runs from 90% of the hard limit (or the iSAMS minimum, if that is higher) to the hard limit itself.
 */
export const BAND = 0.9;
export function band(r: Pick<Rule, 'min' | 'hard'>): { lo: number; hi: number; aim: number } {
  const lo = Math.min(r.hard, Math.max(r.min, Math.ceil(r.hard * BAND)));
  return { lo, hi: r.hard, aim: Math.round((lo + r.hard) / 2) };
}

/** "1,800–2,000 characters (within 10% of the hard limit)" (or "1,800–2,000 chars" when short), or "not in this cycle". */
export function ruleSummary(r: Rule, short = false): string {
  if (!r.on) return 'not in this cycle';
  const unit = r.unit === 'chars' ? (short ? 'chars' : 'characters') : 'words';
  const b = band(r);
  return `${num(b.lo)}–${num(b.hi)} ${unit}${short ? '' : ` (within 10% of the hard limit of ${num(b.hi)})`}`;
}

/** Whether two sets of limits are the same once filled in, so a cycle can tell which template it matches. */
export const sameRules = (a?: Partial<Record<Kind, Limit>>, b?: Partial<Record<Kind, Limit>>) =>
  JSON.stringify(rules(a)) === JSON.stringify(rules(b));

export interface Cycle {
  id: string;
  name: string;
  date: string; // ISO date the cycle is due or was published; used for ordering
  current: boolean;
  limits: Record<Kind, Limit>;
  /** The report cycle's ID in iSAMS, when the cycle came from an iSAMS template. */
  isamsId?: string;
  /**
   * When the cycle was closed and archived (an ISO time). A closed cycle is never the current one: its reports
   * are kept as they stood, read-only, as the history later cycles draw on.
   */
  closed?: string;
}

/**
 * The day a cycle's reports were finished: its due date, or the day it was closed if that came first. Notes
 * written after it count towards the next cycle, even when a cycle is closed before the date it was due.
 */
export const cycleEnd = (c: Pick<Cycle, 'date' | 'closed'>) => {
  const shut = c.closed?.slice(0, 10) ?? '';
  return shut && shut < c.date ? shut : c.date;
};

/**
 * The cycle being written: the open cycle marked current, else the newest open cycle if it is later than the last
 * closed one. A cycle of past reports from before that is never picked up once it closes; with none left, there is
 * no current cycle until the next is started.
 */
export function currentCycle(cycles: Cycle[]): Cycle | undefined {
  const shut = cycles.reduce((m, c) => (c.closed && cycleEnd(c) > m ? cycleEnd(c) : m), '');
  const open = cycles.filter((c) => !c.closed).sort((a, b) => b.date.localeCompare(a.date));
  return open.find((c) => c.current) ?? open.find((c) => !shut || c.date > shut);
}

/** A cycle's name in a list, marked when it is closed. */
export const cycleLabel = (c: Pick<Cycle, 'name' | 'closed'>) => (c.closed ? `${c.name} (closed)` : c.name);

export type Status = 'todo' | 'draft' | 'final';

/** How a pupil got on with the target set in their previous report, in the teacher's judgement. */
export type Verdict = 'met' | 'partly' | 'not' | 'unsure';
export const VERDICT_LABEL: Record<Verdict, string> = {
  met: 'Met',
  partly: 'Partly met',
  not: 'Not yet',
  unsure: "Can't tell",
};

export interface TargetReview {
  /** The earlier report whose target this reviews. */
  from: string;
  /** The target as it stood when it was reviewed. */
  target: string;
  verdict: Verdict;
  /** What shows it, in the teacher's words; goes into the drafting prompt. */
  note: string;
}

export interface Report {
  id: string;
  cycleId: string;
  pupilId: string;
  groupId: string;
  kind: Kind;
  subject: string;
  author: string;
  mine: boolean;
  grades: Record<string, string>;
  text: string;
  aiDraft: string; // the pasted first draft, kept so the app can learn from edits
  query: string; // a question the drafter asked about missing evidence
  status: Status;
  copied: boolean;
  updatedAt: number;
  /** The target this report sets, as corrected by hand ('' for none). When absent it is read from the text. */
  target?: string;
  /** The teacher's verdict on the target set in this pupil's previous report of the same kind and subject. */
  review?: TargetReview;
  /** For tutor and houseparent reports: the academic headlines the teacher ticked. Unset means the app's own pick. */
  focus?: string[];
}

export interface Note {
  id: string;
  pupilId: string;
  date: string;
  text: string;
  context: string;
}

/**
 * A report the teacher wrote in the past, kept only as an example of how they write.
 * It belongs to no pupil on file: dropping a file of old reports needs no matching.
 */
export interface Sample {
  id: string;
  /** All the samples read from one file share a batch, so the file can be removed in one go. */
  batch: string;
  /** The file it came from, without its extension. */
  source: string;
  text: string;
  /** The pupil's first name as written in the report ('' if none was found); swapped out before any prompt. */
  name: string;
  /** Another name the text calls the pupil by (Freddie under a heading of Frederick); swapped out as well. */
  alias?: string;
  kind: Kind;
  subject: string;
  /** Year group or level from the file name, e.g. "2nd Form" or "L6th". */
  level: string;
  /** When it was written, as far as the file name or document says (ISO date, may be ''). */
  date: string;
  addedAt: number;
  /**
   * 'notes': the teacher's notes on the pupil rather than a report. Never imitated; they go into prompts beside the
   * report written from them (the one of the same name in the file of the same name, less "Notes").
   */
  role?: 'notes';
}

export interface Lesson {
  id: string;
  pupilId: string;
  before: string;
  after: string;
  date: string;
}

export interface Voice {
  teacherName: string;
  tone: string[];
  contractions: boolean;
  opening: string;
  closing: string;
  favourites: string;
  banned: string;
  extra: string;
  exemplarIds: string[];
}

export interface ExportCfg {
  idHeader: string;
  commentHeader: string;
  includeNames: boolean;
  includeGrades: boolean;
  finalOnly: boolean;
  /** Column headings taken from the school's own iSAMS upload template; when set, exports follow it exactly. */
  template?: { name: string; headers: string[]; mapping: Record<string, string> };
}

/** One column of an iSAMS template that takes something from the teacher. */
export interface TemplateField {
  col: string; // column letter in the sheet
  title: string;
  role: 'comment' | 'grade';
  min: number; // length limits on a comment, from the template's own rule (0 = none)
  max: number;
  required: boolean;
  options: string[]; // the template's dropdown values, for a grade
  numeric: boolean;
  numMin?: number;
  numMax?: number;
  prompt: string;
  meta: string[]; // iSAMS's hidden IDs above the heading
}

export interface TemplateRow {
  row: number; // row number in the sheet
  isamsId: string;
  forename: string;
  preferred: string;
  surname: string;
  gender: string;
  house: string;
  form: string;
  year: string;
  /** What the file held in each field column when it was loaded, by column letter. */
  values: Record<string, string>;
  pupilId?: string;
  /**
   * iSAMS's ID for the report it already held for this pupil when the file was downloaded
   * (tblReportStoreID): blank when it held none, missing when the file has no such column.
   */
  store?: string;
  /** The version of that report the file carries (intVersion). iSAMS skips a row whose version is older than its own. */
  version?: string;
}

export interface TemplateSheet {
  name: string;
  path: string; // the worksheet's part inside the file
  group: string;
  kind: Kind;
  subject: string;
  fields: TemplateField[];
  rows: TemplateRow[];
  groupId?: string;
}

export interface TemplateInfo {
  title: string;
  teacher: string;
  cycleName: string;
  cycleId: string;
  start: string;
  end: string;
  printing: string;
  downloaded: string;
  reportType: string;
  staffCode: string;
  stamp: string;
}

/** A report template downloaded from iSAMS, kept whole so the export can fill it in place. */
export interface IsamsTemplate {
  id: string;
  /** Same cycle, report type and teacher in iSAMS: a later download of it replaces this one. */
  key: string;
  fileName: string;
  bytes: ArrayBuffer;
  info: TemplateInfo;
  sheets: TemplateSheet[];
  cycleId: string;
  loadedAt: number;
  /** What the last download from the app put in each cell, to show what has changed since. */
  sent?: { at: number; cells: Record<string, string> };
  /**
   * Set once the app is sure of whether this download has been filled: saved by a version of the app that
   * records every filled download, or confirmed by the teacher. Without it and without `sent`, a filled copy
   * may already have gone to iSAMS unrecorded.
   */
  tracked?: boolean;
}

/** A named set of rules for the three report types, applied when a cycle starts (for example interim or end of year). */
export interface LimitTemplate {
  id: string;
  name: string;
  limits: Record<Kind, Limit>;
}

export interface AppSettings {
  templates: LimitTemplate[];
  voice: Voice;
  hideWords: string;
  exportCfg: ExportCfg;
  mappings: Record<string, Record<string, string>>;
  lastBackup: string;
  /** Pupils in one drafting prompt; 0 means as many as the reply can hold at this cycle's length. */
  perPrompt: number;
  /** Which way numeric grades run, by lower-cased heading; unset headings are compared without a direction. */
  gradeScales: Record<string, GradeScale>;
  /**
   * Supplementary subjects given little weight in Tutor and Houseparent reports, comma-separated. They are hardly
   * mentioned unless their grades stand well apart from the pupil's other subjects.
   */
  minorSubjects: string;
}

/** Whether a higher or a lower number is the better grade under a heading. */
export type GradeScale = 'higher' | 'lower';

const preset = (min: number, max: number, hard: number, extra: Partial<Limit> = {}): Limit => ({
  unit: 'chars', min, max, hard, spaces: true, on: true, target: 'warn', paragraphs: false, grades: '', guidance: '', ...extra,
});

export const DEFAULT_LIMITS: Record<Kind, Limit> = {
  subject: preset(600, 850, 900),
  tutor: preset(1000, 1400, 1500),
  house: preset(1300, 1850, 2000),
};

export const DEFAULT_SETTINGS: AppSettings = {
  // Starting points only; edit them to match what iSAMS enforces at your school.
  templates: [
    { id: 'interim', name: 'Interim (short)', limits: { subject: preset(250, 380, 400), tutor: preset(400, 560, 600), house: preset(500, 750, 800) } },
    { id: 'full', name: 'End of term (full)', limits: structuredClone(DEFAULT_LIMITS) },
  ],
  voice: {
    teacherName: '',
    tone: ['Warm and personal', 'Formal and traditional', 'Dry wit where it suits the pupil'],
    contractions: false,
    opening: '',
    closing: '',
    favourites: '',
    banned: '',
    extra: '',
    exemplarIds: [],
  },
  hideWords: '',
  exportCfg: {
    idHeader: 'School ID',
    commentHeader: 'Comment',
    includeNames: true,
    includeGrades: true,
    finalOnly: true,
  },
  mappings: {},
  lastBackup: '',
  perPrompt: 0,
  gradeScales: {},
  minorSubjects: 'Core PE, Learning Support, Games, Sport, PSHE, PSHCE, Wellbeing, Study Skills, Supported Study, EAL',
};

/**
 * How many pupils go into one drafting prompt: the teacher's own number, or as many as a reply can hold,
 * judged from the length of report asked for (about 80,000 characters of reply).
 */
export function batchSize(perPrompt: number, r: Pick<Rule, 'hard' | 'unit'>): number {
  if (perPrompt > 0) return perPrompt;
  const chars = r.unit === 'words' ? r.hard * 6 : r.hard;
  return Math.max(8, Math.min(60, Math.floor(80000 / Math.max(chars, 1))));
}

export const knownAs = (p: Pick<Pupil, 'preferred' | 'forename'>) => p.preferred || p.forename;
export const fullName = (p: Pupil) => `${knownAs(p)} ${p.surname}`.trim();
