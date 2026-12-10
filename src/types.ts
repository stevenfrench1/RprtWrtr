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
}

export interface Cycle {
  id: string;
  name: string;
  date: string; // ISO date the cycle is due or was published; used for ordering
  current: boolean;
  limits: Record<Kind, Limit>;
}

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
  /** Which way numeric grades run, by lower-cased heading; unset headings are compared without a direction. */
  gradeScales: Record<string, GradeScale>;
}

/** Whether a higher or a lower number is the better grade under a heading. */
export type GradeScale = 'higher' | 'lower';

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
  gradeScales: {},
};

export const knownAs = (p: Pick<Pupil, 'preferred' | 'forename'>) => p.preferred || p.forename;
export const fullName = (p: Pupil) => `${knownAs(p)} ${p.surname}`.trim();
