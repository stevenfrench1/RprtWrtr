export type Kind = 'subject' | 'tutor' | 'house';
export const KIND_LABEL: Record<Kind, string> = {
  subject: 'Subject',
  tutor: 'Tutor',
  house: 'Housemaster',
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
}

export interface Group {
  id: string;
  name: string;
  kind: Kind;
  subject: string;
  pupilIds: string[];
}

export interface Limit {
  unit: 'chars' | 'words';
  max: number;
  /** Fewest allowed; set when an iSAMS template requires a minimum length. */
  min?: number;
}

export interface Cycle {
  id: string;
  name: string;
  date: string; // ISO date the cycle is due or was published; used for ordering
  current: boolean;
  limits: Record<Kind, Limit>;
  /** The report cycle's ID in iSAMS, when the cycle came from an iSAMS template. */
  isamsId?: string;
}

export type Status = 'todo' | 'draft' | 'final';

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
}

export interface Note {
  id: string;
  pupilId: string;
  date: string;
  text: string;
  context: string;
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
}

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
  perPrompt: number;
}

export const DEFAULT_LIMITS: Record<Kind, Limit> = {
  subject: { unit: 'chars', max: 900 },
  tutor: { unit: 'chars', max: 1500 },
  house: { unit: 'chars', max: 2000 },
};

export const DEFAULT_SETTINGS: AppSettings = {
  // Starting points only; edit them to match what iSAMS enforces at your school.
  templates: [
    { id: 'interim', name: 'Interim (short)', limits: { subject: { unit: 'chars', max: 400 }, tutor: { unit: 'chars', max: 600 }, house: { unit: 'chars', max: 800 } } },
    { id: 'full', name: 'End of term (full)', limits: { subject: { unit: 'chars', max: 900 }, tutor: { unit: 'chars', max: 1500 }, house: { unit: 'chars', max: 2000 } } },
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
  perPrompt: 12,
};

export const knownAs = (p: Pick<Pupil, 'preferred' | 'forename'>) => p.preferred || p.forename;
export const fullName = (p: Pupil) => `${knownAs(p)} ${p.surname}`.trim();
