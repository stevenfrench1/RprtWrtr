import { useState } from 'react';
import { db, newCycle, saveSettings, setCurrentCycle, wipeAll } from '../db';
import { makeBackup, restoreBackup } from '../lib/backup';
import { loadDemo, removeDemo } from '../lib/demo';
import { KIND_LABEL, type Cycle, type Kind } from '../types';
import { Commit, Field, Icon, useData } from '../ui';

export function SettingsPage() {
  const d = useData();
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [rpass, setRpass] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState('');
  const hasDemo = d.pupils.some((p) => p.isamsId.startsWith('DEMO'));
  const setLimit = (c: Cycle, k: Kind, patch: Partial<Cycle['limits'][Kind]>) =>
    db.cycles.update(c.id, { limits: { ...c.limits, [k]: { ...c.limits[k], ...patch } } });

  return (
    <div className="page">
      <header><h1>Settings</h1></header>

      <div className="card stack">
        <div className="spread">
          <h2>Report cycles</h2>
          <button className="btn sm" onClick={async () => { const c = newCycle('New cycle'); c.current = !d.cycles.length; await db.cycles.add(c); }}><Icon name="plus" size={13} /> Add cycle</button>
        </div>
        <p className="muted small">Each cycle has its own length limit for each kind of report, counted the way iSAMS counts it at your school. The current cycle is the one you are writing; earlier ones are kept for reference.</p>
        {d.cycles.map((c) => (
          <div key={c.id} className="row" style={{ borderTop: '1px solid var(--line)', paddingTop: 12, alignItems: 'flex-end' }}>
            <Field label="Name"><Commit value={c.name} onCommit={(v) => db.cycles.update(c.id, { name: v })} style={{ width: 210 }} /></Field>
            <Field label="Due / published"><Commit type="date" value={c.date} onCommit={(v) => v && db.cycles.update(c.id, { date: v })} /></Field>
            {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
              <Field key={k} label={`${KIND_LABEL[k]} limit`}>
                <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                  <Commit type="number" value={String(c.limits[k].max)} onCommit={(v) => setLimit(c, k, { max: Math.max(1, Number(v) || 1) })} style={{ width: 70 }} />
                  <select value={c.limits[k].unit} onChange={(e) => setLimit(c, k, { unit: e.target.value as 'chars' | 'words' })}>
                    <option value="chars">chars</option><option value="words">words</option>
                  </select>
                </span>
              </Field>
            ))}
            <div className="grow" />
            {c.current ? <span className="pill ok">Current</span> : <button className="btn sm" onClick={() => setCurrentCycle(c.id)}>Make current</button>}
            <button className="btn ghost sm danger" aria-label="Delete cycle"
              onClick={async () => {
                const n = d.reports.filter((r) => r.cycleId === c.id).length;
                if (!confirm(`Delete "${c.name}"${n ? ` and its ${n} reports` : ''}? This cannot be undone.`)) return;
                await db.reports.bulkDelete(d.reports.filter((r) => r.cycleId === c.id).map((r) => r.id));
                await db.cycles.delete(c.id);
              }}><Icon name="trash" size={14} /></button>
          </div>
        ))}
        {!d.cycles.length && <p className="muted small">No cycles yet.</p>}
      </div>

      <div className="card stack mt">
        <h2>Privacy when drafting</h2>
        <p className="muted small">Pupil names, teacher names (Mr, Mrs, Dr and so on) and email addresses are always replaced before a prompt is shown. Add anything else that could identify a child or the school: the school's name, house names, a distinctive nickname, a place.</p>
        <Field label="Also hide these words" hint="one per line or comma-separated">
          <Commit area rows={3} value={d.settings.hideWords} placeholder="e.g. the school's name, house names, the town" onCommit={(v) => saveSettings({ hideWords: v })} />
        </Field>
        <Field label="Pupils per prompt" hint="smaller batches give more careful drafts; larger ones mean fewer pastes">
          <select value={d.settings.perPrompt} onChange={(e) => saveSettings({ perPrompt: Number(e.target.value) })} style={{ width: 120 }}>
            {[4, 6, 8, 12, 16, 30].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </Field>
      </div>

      <div className="card stack mt">
        <h2>Backup and restore</h2>
        <p className="muted small">
          Your work is stored in this browser on this device and nowhere else. A backup is a single file, encrypted with a passphrase you choose; keep it somewhere the school allows for pupil data. There is no way to recover a forgotten passphrase.
          {d.settings.lastBackup && <> Last backup: {new Date(d.settings.lastBackup).toLocaleDateString('en-GB')}.</>}
        </p>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <Field label="Passphrase"><input type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="new-password" /></Field>
          <Field label="Again"><input type="password" value={pass2} onChange={(e) => setPass2(e.target.value)} autoComplete="new-password" /></Field>
          <button className="btn primary" disabled={pass.length < 10 || pass !== pass2}
            onClick={async () => { await makeBackup(pass); setPass(''); setPass2(''); d.toast('Encrypted backup downloaded'); }}>
            <Icon name="lock" /> Download backup
          </button>
          {pass && pass.length < 10 && <span className="muted small">At least 10 characters.</span>}
        </div>
        <div className="row" style={{ alignItems: 'flex-end', borderTop: '1px solid var(--line)', paddingTop: 12 }}>
          <Field label="Restore from a backup file"><input type="file" accept=".rwbackup,.json" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
          <Field label="Passphrase"><input type="password" value={rpass} onChange={(e) => setRpass(e.target.value)} /></Field>
          <button className="btn" disabled={!file || !rpass}
            onClick={async () => {
              if (!confirm('Restoring replaces everything currently in the app with the contents of the backup. Continue?')) return;
              try { await restoreBackup(file!, rpass); setMsg(''); setRpass(''); d.toast('Backup restored'); } catch (e) { setMsg((e as Error).message); }
            }}>Restore</button>
        </div>
        {msg && <div className="callout error">{msg}</div>}
      </div>

      <div className="card stack mt">
        <h2>Data</h2>
        <div className="row">
          {hasDemo ? (
            <button className="btn" onClick={async () => { await removeDemo(); d.toast('Demonstration set removed'); }}>Remove the demonstration set</button>
          ) : (
            <button className="btn" onClick={async () => { await loadDemo(); d.toast('Demonstration set loaded'); }}>Load a fictional demonstration set</button>
          )}
          <button className="btn danger" onClick={async () => { if (confirm('Erase every pupil, report, note and setting from this device? Make a backup first if you may want them again.') && confirm('This really cannot be undone. Erase everything?')) { await wipeAll(); d.toast('Everything erased'); } }}>
            Erase everything on this device
          </button>
        </div>
        <p className="muted small">At the end of a pupil's time with you, delete them under Pupils and sets; records should not be kept longer than the school's retention policy allows.</p>
      </div>
    </div>
  );
}
