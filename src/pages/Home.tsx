import { useState } from 'react';
import { andList, cycleFiles, fileLabel } from '../lib/templates';
import type { Sel } from '../App';
import { loadDemo } from '../lib/demo';
import { KIND_LABEL, KINDS, rules, ruleSummary, type Cycle } from '../types';
import { Icon, useData } from '../ui';
import { closing } from './Template';
import { CycleDialog } from './Cycle';

export function Home({ setSel }: { setSel: (s: Sel) => void }) {
  const d = useData();
  const c = d.current;
  const [dialog, setDialog] = useState<{ cycle?: Cycle } | null>(null);
  const R = rules(c?.limits);
  const hour = new Date().getHours();
  const name = d.settings.voice.teacherName.split(' ')[0];
  const hello = `Good ${hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}${name ? `, ${name}` : ''}`;
  const days = d.settings.lastBackup ? Math.floor((Date.now() - Date.parse(d.settings.lastBackup)) / 864e5) : -1;
  const mineFinal = d.reports.filter((r) => r.mine && r.status === 'final' && r.text.trim()).length + d.samples.filter((s) => s.role !== 'notes').length;
  const voiceSet = !!(d.settings.voice.opening || d.settings.voice.favourites || d.settings.voice.banned || d.settings.voice.extra);

  // Pupils can arrive without a set (with past reports, say); writing needs one, so that counts as not done.
  const loose = d.pupils.length > 0 && !d.groups.length;
  const steps: [boolean, string, string, string][] = [
    loose
      ? [false, 'Put your pupils into sets', `${d.pupils.length} pupils are loaded but none is in a set yet. Reports are written set by set.`, 'write']
      : [d.pupils.length > 0, 'Import your class lists', 'Download your sets from iSAMS as CSV or Excel and drop the file in.', 'import'],
    [mineFinal >= 5, 'Drop in reports you have written before', 'Word, PDF or text files, any layout. The app reads your style from them and writes every draft that way; nothing to fill in.', 'voice'],
    [voiceSet, 'Describe your voice', 'Five minutes on how you open, how you close and what you would never write.', 'voice'],
    [d.cycles.length > 0, 'Start this report cycle', 'Choose which English Teacher, Tutor and Houseparent reports you are writing, and set the minimum, maximum and hard maximum for each from a template.', '@cycle'],
  ];
  const todo = steps.filter((s) => !s[0]);

  return (
    <div className="page">
      <header>
        <h1>{hello}</h1>
        <p>{c ? <>Current cycle: <b>{c.name}</b>{c.date && <>, due {new Date(c.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}</>}.</> : 'Reports that sound like you, with the drudgery taken out.'}</p>
        {c && (
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn sm" onClick={() => setDialog({ cycle: c })}><Icon name="cog" size={13} /> Cycle settings</button>
            <button className="btn sm" onClick={() => setDialog({})}><Icon name="plus" size={13} /> Start a new cycle</button>
          </div>
        )}
      </header>

      {todo.length > 0 && (
        <div className="card stack" style={{ marginBottom: 22 }}>
          <div className="spread">
            <h2>Getting started</h2>
            {!d.pupils.length && <button className="btn sm" onClick={async () => { await loadDemo(); d.toast('Demonstration set loaded; every pupil in it is fictional'); }}>Load a fictional demonstration set</button>}
          </div>
          {steps.map(([ok, title, why, route]) => (
            <div key={title} className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
              <span className={`pill ${ok ? 'ok' : ''}`} style={{ marginTop: 2 }}>{ok ? <Icon name="check" size={12} /> : '·'}</span>
              <div className="grow"><b style={{ fontWeight: 600 }}>{title}</b><div className="muted small">{why}</div></div>
              {!ok && <button className="btn sm" onClick={() => (route === '@cycle' ? setDialog({}) : d.go(route))}>{route === '@cycle' ? 'Start' : 'Open'}</button>}
            </div>
          ))}
        </div>
      )}

      {c && d.groups.length > 0 && KINDS.map((k) => {
        const sets = d.groups.filter((g) => g.kind === k);
        if (!sets.length) return null;
        if (!R[k].on) return (
          <p key={k} className="muted small" style={{ margin: '0 0 18px' }}>
            {KIND_LABEL[k]} reports are not part of this cycle. <button className="btn ghost sm" onClick={() => setDialog({ cycle: c })}>Change</button>
          </p>
        );
        return (
          <section key={k} style={{ marginBottom: 22 }}>
            <div className="row" style={{ marginBottom: 10, gap: 12 }}>
              <h3>{KIND_LABEL[k]} reports</h3>
              <span className="muted small">{ruleSummary(R[k])}{R[k].target === 'required' ? ' · target required' : R[k].target === 'off' ? ' · no target' : ''}{R[k].paragraphs ? ' · paragraphs' : ''}</span>
            </div>
            <div className="grid">
              {sets.map((g) => {
                const rs = d.reports.filter((r) => r.cycleId === c.id && r.groupId === g.id && r.mine);
                const total = g.pupilIds.length;
                const fin = rs.filter((r) => r.status === 'final').length;
                const dr = rs.filter((r) => r.status === 'draft').length;
                const tpls = cycleFiles(d.templates, c.id).filter((t) => t.sheets.some((s) => s.groupId === g.id));
                const tpl = tpls[0];
                const shut = tpl ? closing(tpl.info.end) : null;
                return (
                  <div key={g.id} className="card stack">
                    <div className="spread">
                      <h2>{g.name}</h2>
                      {g.subject && <span className="pill">{g.subject}</span>}
                    </div>
                    {tpl && (
                      <div className="spread">
                        <span className="small muted">{tpls.length > 1 ? `One file per year group: ${andList(tpls.map(fileLabel))}` : 'From the iSAMS template'}{shut?.text ? <> · <span className={shut.level ? `pill ${shut.level}` : ''}>{shut.text}</span></> : null}</span>
                        <button className="btn ghost sm" onClick={() => d.go('export')}><Icon name="up" size={13} /> iSAMS file</button>
                      </div>
                    )}
                    <div className="bar"><i style={{ width: `${(fin / Math.max(total, 1)) * 100}%` }} /><i className="d" style={{ width: `${(dr / Math.max(total, 1)) * 100}%` }} /></div>
                    <div className="spread">
                      <span className="muted small">{fin} final · {dr} in draft · {Math.max(total - fin - dr, 0)} to start</span>
                      <button className="btn sm primary" onClick={() => { setSel({ cycleId: c.id, groupId: g.id, pupilId: '', kind: k }); d.go('write'); }}>
                        {fin === total && total ? 'Review' : fin + dr ? 'Continue' : 'Start'} <Icon name="arrow" size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}

      {d.pupils.length > 0 && (
        <div className="grid mt">
          <div className="card stack">
            <h2>Notes this term</h2>
            <p className="muted small">{d.notes.length} recorded across {new Set(d.notes.map((n) => n.pupilId)).size} of {d.pupils.length} pupils. Press <kbd>N</kbd> anywhere to add one.</p>
            <div><button className="btn sm" onClick={() => d.quickNote()}><Icon name="plus" size={13} /> Quick note</button></div>
          </div>
          <div className="card stack">
            <h2>Backup</h2>
            <p className={`small ${days < 0 || days > 14 ? '' : 'muted'}`}>
              {days < 0 ? 'No backup yet. Your work lives only in this browser; clearing browser data would remove it.' : days === 0 ? 'Backed up today.' : `Last backed up ${days} day${days === 1 ? '' : 's'} ago.`}
            </p>
            <div><button className="btn sm" onClick={() => d.go('settings')}>Make an encrypted backup</button></div>
          </div>
        </div>
      )}
      {dialog && <CycleDialog cycle={dialog.cycle} onClose={() => setDialog(null)} />}
    </div>
  );
}
