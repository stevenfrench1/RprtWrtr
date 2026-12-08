import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { db, mergeSettings, today, uid } from './db';
import { Home } from './pages/Home';
import { ImportPage } from './pages/Import';
import { ExportPage } from './pages/Export';
import { NotesPage } from './pages/Notes';
import { PupilsPage } from './pages/Pupils';
import { SettingsPage } from './pages/Settings';
import { VoicePage } from './pages/Voice';
import { Write } from './pages/Write';
import { fullName } from './types';
import { byName, DataCtx, Dialog, Field, Icon, type Data } from './ui';

const NAV: [string, string, string][] = [
  ['home', 'Home', 'home'],
  ['write', 'Write', 'pen'],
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
}

export function App() {
  const pupils = useLiveQuery(() => db.pupils.toArray());
  const groups = useLiveQuery(() => db.groups.toArray());
  const cycles = useLiveQuery(() => db.cycles.toArray());
  const reports = useLiveQuery(() => db.reports.toArray());
  const notes = useLiveQuery(() => db.notes.toArray());
  const lessons = useLiveQuery(() => db.lessons.toArray());
  const stored = useLiveQuery(async () => (await db.settings.get('app'))?.value ?? null);

  const [route, setRoute] = useState(() => location.hash.slice(2) || 'home');
  const [sel, setSel] = useState<Sel>({ cycleId: '', groupId: '', pupilId: '' });
  const [toastMsg, setToast] = useState('');
  const [noteFor, setNoteFor] = useState<string | null>(null);

  useEffect(() => {
    const h = () => setRoute(location.hash.slice(2) || 'home');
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
    if (!pupils || !groups || !cycles || !reports || !notes || !lessons || stored === undefined) return null;
    const sorted = [...cycles].sort((a, b) => b.date.localeCompare(a.date));
    return {
      pupils, groups, cycles: sorted, reports, notes, lessons,
      settings: mergeSettings(stored),
      pupilMap: new Map(pupils.map((p) => [p.id, p])),
      groupMap: new Map(groups.map((g) => [g.id, g])),
      cycleMap: new Map(cycles.map((c) => [c.id, c])),
      current: sorted.find((c) => c.current) ?? sorted[0],
      go,
      toast: setToast,
      quickNote: (id) => setNoteFor(id ?? ''),
    };
  }, [pupils, groups, cycles, reports, notes, lessons, stored, go]);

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
          {page === 'home' && <Home setSel={setSel} />}
          {page === 'write' && <Write sel={sel} setSel={setSel} />}
          {page === 'notes' && <NotesPage />}
          {page === 'pupils' && <PupilsPage />}
          {page === 'voice' && <VoicePage />}
          {page === 'import' && <ImportPage />}
          {page === 'export' && <ExportPage />}
          {page === 'settings' && <SettingsPage />}
        </main>
      </div>
      {noteFor !== null && <QuickNote pupilId={noteFor} data={data} onClose={() => setNoteFor(null)} />}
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
