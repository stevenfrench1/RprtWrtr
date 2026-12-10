import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db, mergeSettings, today, uid } from './db';
import { isProseFile, learnFiles, type Learned } from './lib/learn';
import { scalesWithDefaults } from './lib/progress';
import { useNewVersion } from './lib/update';
import { Home } from './pages/Home';
import { ImportPage } from './pages/Import';
import { ExportPage } from './pages/Export';
import { NotesPage } from './pages/Notes';
import { ProgressPage } from './pages/Progress';
import { PupilsPage } from './pages/Pupils';
import { SettingsPage } from './pages/Settings';
import { VoicePage } from './pages/Voice';
import { Write } from './pages/Write';
import { currentCycle, fullName, type Kind } from './types';
import { byName, DataCtx, Dialog, Field, Icon, type Data } from './ui';

const NAV: [string, string, string][] = [
  ['home', 'Home', 'home'],
  ['write', 'Write', 'pen'],
  ['progress', 'Progress', 'chart'],
  ['notes', 'Notes', 'note'],
  ['pupils', 'Pupils and sets', 'people'],
  ['voice', 'My voice', 'voice'],
];
const NAV2: [string, string, string][] = [
  ['import', 'Import from iSAMS', 'down'],
  ['export', 'Export to iSAMS', 'up'],
  ['settings', 'Settings', 'cog'],
];

export interface Sel {
  cycleId: string;
  groupId: string;
  pupilId: string;
  /** The report type chosen on the Write screen, kept even when that type has no sets yet. */
  kind?: Kind;
}

export function App() {
  const pupils = useLiveQuery(() => db.pupils.toArray());
  const groups = useLiveQuery(() => db.groups.toArray());
  const cycles = useLiveQuery(() => db.cycles.toArray());
  const reports = useLiveQuery(() => db.reports.toArray());
  const notes = useLiveQuery(() => db.notes.toArray());
  const lessons = useLiveQuery(() => db.lessons.toArray());
  const samples = useLiveQuery(() => db.samples.toArray());
  const templates = useLiveQuery(() => db.templates.toArray());
  const stored = useLiveQuery(async () => (await db.settings.get('app'))?.value ?? null);

  const [route, setRoute] = useState(() => location.hash.slice(2) || 'home');
  const [sel, setSel] = useState<Sel>({ cycleId: '', groupId: '', pupilId: '' });
  const [toastMsg, setToast] = useState('');
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [incoming, setIncoming] = useState<File[]>([]);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);

  const [learned, setLearned] = useState<Data['learned']>(null);
  // A fix that goes live reaches a tab left open only once it is reloaded.
  const newer = useNewVersion();
  const teacher = useRef('');
  teacher.current = mergeSettings(stored).voice.teacherName;

  // Files from anywhere. Word, PDF and text files of past reports are read and kept as examples of
  // your writing straight away; spreadsheets and screenshots go to the import screen; a backup to Settings.
  const addFiles = useCallback(async (dropped: File[]) => {
    const backup = dropped.find((f) => /\.rwbackup$/i.test(f.name));
    const prose = dropped.filter((f) => isProseFile(f.name));
    const sheets = dropped.filter((f) => !prose.includes(f) && (f.type.startsWith('image/') || /\.(csv|tsv|xlsx|xlsm|xls)$/i.test(f.name)));
    const other = dropped.filter((f) => f !== backup && !prose.includes(f) && !sheets.includes(f));
    if (other.length)
      setToast(`Cannot read ${other.map((f) => f.name).join(', ')}. Use Word, PDF, text, CSV, Excel, an image or a backup file.`);
    let got: Learned = { files: [], toImport: [], failed: [] };
    if (prose.length) {
      setLearned({ files: [], failed: [], busy: true });
      if (!sheets.length) location.hash = '/voice';
      try {
        got = await learnFiles(prose, teacher.current);
        setLearned(got.files.length || got.failed.length ? { files: got.files, failed: got.failed } : null);
      } catch (e) {
        setLearned({ files: [], failed: [`Could not save those reports: ${(e as Error).message}.`] });
      }
    }
    const queue = [...sheets, ...got.toImport];
    if (queue.length) {
      setIncoming((q) => [...q, ...queue]);
      location.hash = '/import';
      const n = got.files.filter((f) => !f.role).reduce((a, f) => a + f.added, 0);
      if (n) setToast(`${n} past report${n === 1 ? '' : 's'} added to My voice`);
    } else if (!prose.length && backup) {
      setRestoreFile(backup);
      location.hash = '/settings';
    }
  }, []);

  // Drop a file anywhere in the app.
  useEffect(() => {
    let depth = 0;
    const files = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    const enter = (e: DragEvent) => { if (files(e)) { depth++; setDragging(true); } };
    const leave = (e: DragEvent) => { if (files(e) && --depth <= 0) { depth = 0; setDragging(false); } };
    const over = (e: DragEvent) => { if (files(e)) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      addFiles([...(e.dataTransfer?.files ?? [])]);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, [addFiles]);
  const takeIncoming = useCallback(() => setIncoming((q) => q.slice(1)), []);

  useEffect(() => {
    // A link such as #/write?cycle=…&group=… opens that set.
    const h = () => {
      const r = location.hash.slice(2) || 'home';
      setRoute(r);
      const q = new URLSearchParams(r.split('?')[1] ?? '');
      if (q.get('group') || q.get('cycle')) setSel({ cycleId: q.get('cycle') ?? '', groupId: q.get('group') ?? '', pupilId: '' });
    };
    h();
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, []);
  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToast(''), 2600);
    return () => clearTimeout(t);
  }, [toastMsg]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key === 'n' && !e.metaKey && !e.ctrlKey && !e.altKey && !/INPUT|TEXTAREA|SELECT/.test(el.tagName)) {
        e.preventDefault();
        setNoteFor('');
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const go = useCallback((r: string) => {
    location.hash = `/${r}`;
  }, []);

  const data = useMemo<Data | null>(() => {
    if (!pupils || !groups || !cycles || !reports || !notes || !lessons || !samples || !templates || stored === undefined) return null;
    const sorted = [...cycles].sort((a, b) => b.date.localeCompare(a.date));
    const settings = mergeSettings(stored);
    return {
      pupils, groups, cycles: sorted, reports, notes, lessons, samples, templates,
      settings,
      scales: scalesWithDefaults(reports, settings.gradeScales),
      pupilMap: new Map(pupils.map((p) => [p.id, p])),
      groupMap: new Map(groups.map((g) => [g.id, g])),
      cycleMap: new Map(cycles.map((c) => [c.id, c])),
      // A closed cycle is archived, never the one being written: once the last closes there is none until the next starts.
      current: currentCycle(sorted),
      go,
      toast: setToast,
      quickNote: (id) => setNoteFor(id ?? ''),
      addFiles, learned, clearLearned: () => setLearned(null),
      incoming, takeIncoming, restoreFile, setRestoreFile,
    };
  }, [pupils, groups, cycles, reports, notes, lessons, samples, templates, stored, go, addFiles, learned, incoming, takeIncoming, restoreFile]);

  if (!data) return null;
  const page = route.split('?')[0];

  return (
    <DataCtx.Provider value={data}>
      <div className="shell">
        <nav className="side">
          <div className="brand">RprtWrtr</div>
          {NAV.map(([r, label, icon]) => (
            <button key={r} className={`nav ${page === r ? 'on' : ''}`} onClick={() => go(r)}>
              <Icon name={icon} /> {label}
              {r === 'notes' && data.notes.length > 0 && <span className="count">{data.notes.length}</span>}
            </button>
          ))}
          <h3>iSAMS</h3>
          {NAV2.slice(0, 2).map(([r, label, icon]) => (
            <button key={r} className={`nav ${page === r ? 'on' : ''}`} onClick={() => go(r)}>
              <Icon name={icon} /> {label}
            </button>
          ))}
          <div className="gap" />
          <button className="nav" onClick={() => setNoteFor('')}>
            <Icon name="plus" /> Quick note <span className="count"><kbd>N</kbd></span>
          </button>
          <button className={`nav ${page === 'settings' ? 'on' : ''}`} onClick={() => go('settings')}>
            <Icon name="cog" /> Settings
          </button>
          <div className="private">
            <Icon name="lock" size={14} />
            <span>Everything is stored on this device only. Nothing is uploaded.</span>
          </div>
        </nav>
        <main className="main">
          {newer && (
            <div className="callout warn spread" role="status" style={{ marginBottom: 16 }}>
              <span>A newer version of RprtWrtr is live. Reload to use it; everything you have saved stays on this device.</span>
              <button className="btn primary sm" onClick={() => location.reload()}>Reload</button>
            </div>
          )}
          {page === 'home' && <Home setSel={setSel} />}
          {page === 'write' && <Write sel={sel} setSel={setSel} />}
          {page === 'progress' && <ProgressPage sel={sel} setSel={setSel} />}
          {page === 'notes' && <NotesPage />}
          {page === 'pupils' && <PupilsPage />}
          {page === 'voice' && <VoicePage />}
          {page === 'import' && <ImportPage />}
          {page === 'export' && <ExportPage />}
          {page === 'settings' && <SettingsPage />}
        </main>
      </div>
      {noteFor !== null && <QuickNote pupilId={noteFor} data={data} onClose={() => setNoteFor(null)} />}
      {dragging && (
        <div className="dropveil">
          <div>
            <Icon name="down" size={30} />
            <h2>Drop to add</h2>
            <p>Old reports you have written (Word, PDF or text) are read for your style straight away, with nothing to fill in. Your iSAMS report template, class lists, grades, screenshots and backups go where they belong. Nothing leaves this device.</p>
          </div>
        </div>
      )}
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </DataCtx.Provider>
  );
}

function QuickNote({ pupilId, data, onClose }: { pupilId: string; data: Data; onClose: () => void }) {
  const [pid, setPid] = useState(pupilId);
  const [who, setWho] = useState('');
  const [text, setText] = useState('');
  const [context, setContext] = useState('');
  const sorted = useMemo(() => [...data.pupils].sort(byName), [data.pupils]);
  const match = useMemo(() => {
    const q = who.trim().toLowerCase();
    if (!q) return [];
    return sorted.filter((p) => fullName(p).toLowerCase().includes(q) || p.forename.toLowerCase().startsWith(q)).slice(0, 6);
  }, [who, sorted]);
  const pupil = data.pupilMap.get(pid);
  const contexts = ['', ...new Set(data.groups.map((g) => (g.kind === 'subject' ? g.subject || g.name : g.kind === 'tutor' ? 'Tutor' : 'House')))];
  const save = async (again: boolean) => {
    if (!pupil || !text.trim()) return;
    await db.notes.add({ id: uid(), pupilId: pupil.id, date: today(), text: text.trim(), context });
    data.toast(`Note saved for ${fullName(pupil)}`);
    if (again) {
      setText('');
      setPid('');
      setWho('');
    } else onClose();
  };
  return (
    <Dialog title="Quick note" narrow onClose={onClose}
      footer={<>
        <span className="muted small"><kbd>⌘</kbd> <kbd>Enter</kbd> saves</span>
        <span className="row">
          <button className="btn" disabled={!pupil || !text.trim()} onClick={() => save(true)}>Save and add another</button>
          <button className="btn primary" disabled={!pupil || !text.trim()} onClick={() => save(false)}>Save</button>
        </span>
      </>}>
      {pupil ? (
        <div className="spread">
          <b>{fullName(pupil)} <span className="muted small">{[pupil.year && `Year ${pupil.year}`, pupil.house].filter(Boolean).join(' · ')}</span></b>
          <button className="btn ghost sm" onClick={() => setPid('')}>Change</button>
        </div>
      ) : (
        <Field label="Pupil">
          <input type="text" autoFocus value={who} placeholder="Start typing a name" onChange={(e) => setWho(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && match[0] && setPid(match[0].id)} />
          <div className="row">
            {match.map((p) => (
              <button key={p.id} className="btn sm" onClick={() => setPid(p.id)}>{fullName(p)}</button>
            ))}
            {!data.pupils.length && <span className="muted small">No pupils yet; import a class list first.</span>}
          </div>
        </Field>
      )}
      <Field label="What did you notice?" hint="Specific moments make the best reports.">
        <textarea rows={4} value={text} autoFocus={!!pupil} key={pid} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === 'Enter' && save(false)} />
      </Field>
      <Field label="Context" hint="(optional)">
        <select value={context} onChange={(e) => setContext(e.target.value)}>
          {contexts.map((c) => <option key={c} value={c}>{c || 'General'}</option>)}
        </select>
      </Field>
    </Dialog>
  );
}
