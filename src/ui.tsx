import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Learned } from './lib/learn';
import type { Dir } from './lib/progress';
import { VERDICT_LABEL, type AppSettings, type Cycle, type GradeScale, type Group, type IsamsTemplate, type Lesson, type Note, type Pupil, type Report, type Sample, type Verdict } from './types';

export interface Data {
  pupils: Pupil[];
  groups: Group[];
  cycles: Cycle[];
  reports: Report[];
  notes: Note[];
  lessons: Lesson[];
  /** Past reports kept as examples of the teacher's writing. */
  samples: Sample[];
  /** Report templates downloaded from iSAMS, kept to be filled in for upload. */
  templates: IsamsTemplate[];
  settings: AppSettings;
  /** Which way each numbered grade heading runs: the teacher's settings, with 1 best by default on the 1 to 5 scale. */
  scales: Record<string, GradeScale>;
  pupilMap: Map<string, Pupil>;
  groupMap: Map<string, Group>;
  cycleMap: Map<string, Cycle>;
  current?: Cycle;
  go: (route: string) => void;
  toast: (msg: string) => void;
  quickNote: (pupilId?: string) => void;
  /** Take files however they arrive (dropped, chosen or from the import screen) and send each where it belongs. */
  addFiles: (files: File[]) => void;
  /** What the last files of past reports added, shown on My voice. */
  learned: (Pick<Learned, 'files' | 'failed'> & { busy?: boolean }) | null;
  clearLearned: () => void;
  /** Files dropped anywhere in the app, waiting for the import screen to take them one at a time. */
  incoming: File[];
  takeIncoming: () => void;
  /** A backup file dropped on the app, waiting for its passphrase in Settings. */
  restoreFile: File | null;
  setRestoreFile: (f: File | null) => void;
}

export const DataCtx = createContext<Data>(null as unknown as Data);
export const useData = () => useContext(DataCtx);

const PATHS: Record<string, string> = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  pen: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  note: 'M4 4h16v12l-4 4H4zM16 20v-4h4M8 9h8M8 13h5',
  people: 'M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 20v-2a4 4 0 0 0-3-3.9M16 2.1a4 4 0 0 1 0 7.8',
  voice: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3M19 10v2a7 7 0 0 1-14 0v-2M12 19v3',
  down: 'M12 3v12m0 0-4-4m4 4 4-4M4 21h16',
  up: 'M12 15V3m0 0L8 7m4-4 4 4M4 21h16',
  cog: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.9 2.9l-.1-.1a1.7 1.7 0 0 0-2.8 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.8-1.2l-.1.1a2 2 0 1 1-2.9-2.9l.1-.1a1.7 1.7 0 0 0-1.2-2.8H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.8l-.1-.1a2 2 0 1 1 2.9-2.9l.1.1a1.7 1.7 0 0 0 2.8-1.2V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.8 1.2l.1-.1a2 2 0 1 1 2.9 2.9l-.1.1a1.7 1.7 0 0 0 1.2 2.8h.1a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1',
  lock: 'M6 11V7a6 6 0 0 1 12 0v4M5 11h14v10H5z',
  plus: 'M12 5v14M5 12h14',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  check: 'm5 12 5 5L20 7',
  x: 'M6 6l12 12M18 6 6 18',
  spark: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  arrow: 'M5 12h14m0 0-5-5m5 5-5 5',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  chart: 'M3 21h18M7 17v-5M12 17V7M17 17v-8',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M12 16v-4M12 8h.01',
  external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
};

export function Icon({ name, size = 16 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}

export function Dialog(props: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; narrow?: boolean; wide?: boolean; head?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      // Only the dialog on top closes; one opened from inside another leaves its parent open.
      const all = document.querySelectorAll('.dialog');
      if (e.key === 'Escape' && all[all.length - 1] === ref.current) props.onClose();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div ref={ref} className={`dialog ${props.narrow ? 'narrow' : ''} ${props.wide ? 'wide' : ''}`} role="dialog" aria-label={props.title}>
        <header>
          <h2>{props.title}</h2>
          {props.head}
          <button className="btn ghost sm" onClick={props.onClose} aria-label="Close"><Icon name="x" /></button>
        </header>
        <div className="body">{props.children}</div>
        {props.footer && <footer>{props.footer}</footer>}
      </div>
    </div>
  );
}

export function Seg<T extends string>(props: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="tablist">
      {props.options.map(([v, label]) => (
        <button key={v} role="tab" aria-selected={v === props.value} className={v === props.value ? 'on' : ''} onClick={() => props.onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function Field(props: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>
        {props.label} {props.hint && <span className="hint">{props.hint}</span>}
      </span>
      {props.children}
    </label>
  );
}

/** A text input that edits a local copy and commits when you leave it. */
export function Commit(props: { value: string; onCommit: (v: string) => void; area?: boolean; rows?: number; placeholder?: string; type?: string; style?: React.CSSProperties; disabled?: boolean; min?: number; 'aria-label'?: string }) {
  const [v, setV] = useState(props.value);
  useEffect(() => setV(props.value), [props.value]);
  const common = {
    value: v,
    placeholder: props.placeholder,
    style: props.style,
    disabled: props.disabled,
    'aria-label': props['aria-label'],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV(e.target.value),
    onBlur: () => v !== props.value && props.onCommit(v),
  };
  return props.area ? <textarea rows={props.rows ?? 3} {...common} /> : <input type={props.type ?? 'text'} min={props.min} {...common} />;
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

export const byName = (a: Pupil, b: Pupil) =>
  a.surname.localeCompare(b.surname) || (a.preferred || a.forename).localeCompare(b.preferred || b.forename);

const CHANGE: Record<Dir, [string, string]> = {
  up: ['▲', 'up from'],
  down: ['▼', 'down from'],
  same: ['=', 'unchanged from'],
  changed: ['•', 'was'],
};

/** A small mark for how a grade moved since last time; "changed" means the app cannot tell which way is better. */
export function Change({ dir, before }: { dir: Dir; before: string }) {
  const [mark, words] = CHANGE[dir];
  const title = `${words[0].toUpperCase()}${words.slice(1)} ${before}${dir === 'changed' ? ' (set which way this grade runs to see up or down)' : ''}`;
  return <span className={`chg ${dir}`} title={title} aria-label={title}>{mark}</span>;
}

const VERDICT_TONE: Record<Verdict, string> = { met: 'ok', partly: 'info', not: 'warn', unsure: '' };

export function VerdictPill({ verdict }: { verdict: Verdict }) {
  return <span className={`pill ${VERDICT_TONE[verdict]}`}>{VERDICT_LABEL[verdict]}</span>;
}
