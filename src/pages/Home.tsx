import type { Sel } from '../App';
import { loadDemo } from '../lib/demo';
import { KIND_LABEL } from '../types';
import { Icon, useData } from '../ui';
import { closing } from './Template';

export function Home({ setSel }: { setSel: (s: Sel) => void }) {
  const d = useData();
  const c = d.current;
  const hour = new Date().getHours();
  const name = d.settings.voice.teacherName.split(' ')[0];
  const hello = `Good ${hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}${name ? `, ${name}` : ''}`;
  const days = d.settings.lastBackup ? Math.floor((Date.now() - Date.parse(d.settings.lastBackup)) / 864e5) : -1;
  const mineFinal = d.reports.filter((r) => r.mine && r.status === 'final' && r.text.trim()).length;
  const voiceSet = !!(d.settings.voice.opening || d.settings.voice.favourites || d.settings.voice.banned || d.settings.voice.extra);

  const steps: [boolean, string, string, string][] = [
    [d.pupils.length > 0, 'Import your class lists', 'Download your sets from iSAMS as CSV or Excel and drop the file in.', 'import'],
    [mineFinal >= 5, 'Import reports you have written before', 'They teach the app your voice and sit beside each new report for reference.', 'import'],
    [voiceSet, 'Describe your voice', 'Five minutes on how you open, how you close and what you would never write.', 'voice'],
    [d.cycles.length > 0, 'Set up this report cycle', 'Name it and set the length limit for each kind of report.', 'settings'],
  ];
  const todo = steps.filter((s) => !s[0]);

  return (
    <div className="page">
      <header>
        <h1>{hello}</h1>
        <p>{c ? <>Current cycle: <b>{c.name}</b>{c.date && <>, due {new Date(c.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}</>}.</> : 'Reports that sound like you, with the drudgery taken out.'}</p>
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
              {!ok && <button className="btn sm" onClick={() => d.go(route)}>Open</button>}
            </div>
          ))}
        </div>
      )}

      {c && d.groups.length > 0 && (
        <>
          <h3 style={{ marginBottom: 10 }}>Your sets this cycle</h3>
          <div className="grid">
            {d.groups.map((g) => {
              const rs = d.reports.filter((r) => r.cycleId === c.id && r.groupId === g.id && r.mine);
              const total = g.pupilIds.length;
              const fin = rs.filter((r) => r.status === 'final').length;
              const dr = rs.filter((r) => r.status === 'draft').length;
              const tpl = d.templates.find((t) => t.cycleId === c.id && t.sheets.some((s) => s.groupId === g.id));
              const shut = tpl ? closing(tpl.info.end) : null;
              return (
                <div key={g.id} className="card stack">
                  <div className="spread">
                    <h2>{g.name}</h2>
                    <span className="pill">{KIND_LABEL[g.kind]}</span>
                  </div>
                  {tpl && (
                    <div className="spread">
                      <span className="small muted">From the iSAMS template{shut?.text ? <> · <span className={shut.level ? `pill ${shut.level}` : ''}>{shut.text}</span></> : null}</span>
                      <button className="btn ghost sm" onClick={() => d.go('export')}><Icon name="up" size={13} /> iSAMS file</button>
                    </div>
                  )}
                  <div className="bar"><i style={{ width: `${(fin / Math.max(total, 1)) * 100}%` }} /><i className="d" style={{ width: `${(dr / Math.max(total, 1)) * 100}%` }} /></div>
                  <div className="spread">
                    <span className="muted small">{fin} final · {dr} in draft · {Math.max(total - fin - dr, 0)} to start</span>
                    <button className="btn sm primary" onClick={() => { setSel({ cycleId: c.id, groupId: g.id, pupilId: '' }); d.go('write'); }}>
                      {fin === total && total ? 'Review' : fin + dr ? 'Continue' : 'Start'} <Icon name="arrow" size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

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
    </div>
  );
}
