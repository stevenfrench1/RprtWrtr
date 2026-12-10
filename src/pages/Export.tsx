import { useMemo, useState } from 'react';
import { db, saveSettings } from '../db';
import { buildExport, downloadCsv, downloadXlsx } from '../lib/isams';
import { fullName, type ExportCfg } from '../types';
import { byName, Commit, copyText, Field, Icon, Seg, useData } from '../ui';

export function ExportPage() {
  const d = useData();
  const [mode, setMode] = useState<'file' | 'copy'>('file');
  const [cycleId, setCycleId] = useState(d.current?.id ?? '');
  const [pickedGroup, setGroupId] = useState('');
  const cfg = d.settings.exportCfg;
  const set = (patch: Partial<ExportCfg>) => saveSettings({ exportCfg: { ...cfg, ...patch } });
  const cycle = d.cycleMap.get(cycleId) ?? d.current;

  // Only the sets you have reports for in this cycle, each with how far it has got.
  const inCycle = useMemo(
    () => d.reports.filter((r) => r.mine && r.cycleId === cycle?.id && r.groupId && d.groupMap.has(r.groupId) && d.pupilMap.has(r.pupilId)),
    [d.reports, cycle?.id, d.groupMap, d.pupilMap],
  );
  const sets = d.groups
    .map((g) => ({ g, all: inCycle.filter((r) => r.groupId === g.id) }))
    .filter((x) => x.all.length)
    .map((x) => ({ ...x, final: x.all.filter((r) => r.status === 'final').length }));
  const groupId = sets.some((x) => x.g.id === pickedGroup) ? pickedGroup : '';
  const reports = useMemo(() => inCycle.filter((r) => !groupId || r.groupId === groupId), [inCycle, groupId]);
  const table = useMemo(() => buildExport(reports, d.pupilMap, d.groupMap, cfg, cycle?.name ?? ''), [reports, d.pupilMap, d.groupMap, cfg, cycle?.name]);
  const unfinished = reports.filter((r) => r.status !== 'final').map((r) => d.pupilMap.get(r.pupilId)!).sort(byName);
  const going = reports.filter((r) => (cfg.finalOnly ? r.status === 'final' : r.text.trim()));
  const noId = [...new Map(going.map((r) => d.pupilMap.get(r.pupilId)!).filter((p) => !p.isamsId.trim()).map((p) => [p.id, p])).values()].sort(byName);
  const slug = (t = '') => t.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '');
  const stem = `reports-${slug(cycle?.name)}${groupId ? `-${slug(d.groupMap.get(groupId)?.name)}` : ''}`;
  const list = reports
    .filter((r) => r.text.trim() && d.pupilMap.has(r.pupilId) && (!cfg.finalOnly || r.status === 'final'))
    .sort((a, b) => (d.groupMap.get(a.groupId)?.name ?? '').localeCompare(d.groupMap.get(b.groupId)?.name ?? '') || byName(d.pupilMap.get(a.pupilId)!, d.pupilMap.get(b.pupilId)!));

  if (!cycle)
    return <div className="page"><div className="empty card"><h2>Nothing to export yet</h2><p>Reports appear here once you have a cycle and some finished reports.</p></div></div>;

  return (
    <div className="page">
      <header>
        <h1>Export to iSAMS</h1>
        <p>Two routes back into iSAMS: a file keyed on School ID for the report import, or a copy-through list for pasting each comment into the iSAMS report editor.</p>
      </header>

      <div className="row" style={{ marginBottom: 14 }}>
        <Seg value={mode} onChange={setMode} options={[['file', 'File for upload'], ['copy', 'Copy one by one']]} />
        <select value={cycle.id} onChange={(e) => setCycleId(e.target.value)}>
          {d.cycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
          <option value="">All my sets ({inCycle.filter((r) => r.status === 'final').length} of {inCycle.length} final)</option>
          {sets.map(({ g, all, final }) => <option key={g.id} value={g.id}>{g.name} ({final} of {all.length} final)</option>)}
        </select>
        <label className="check small"><input type="checkbox" checked={cfg.finalOnly} onChange={(e) => set({ finalOnly: e.target.checked })} /> Final reports only</label>
      </div>

      {!inCycle.length && (
        <div className="callout" style={{ marginBottom: 12 }}>
          You have no reports in {cycle.name} yet. Open a set under Write to start them, or choose another cycle above.
        </div>
      )}
      {unfinished.length > 0 && (
        <div className="callout warn spread" style={{ marginBottom: 12 }}>
          <span>
            {unfinished.length} report{unfinished.length === 1 ? ' is' : 's are'} not yet marked final{cfg.finalOnly ? ' and will be left out' : ''}: {unfinished.slice(0, 6).map(fullName).join(', ')}{unfinished.length > 6 ? ` and ${unfinished.length - 6} more` : ''}.
          </span>
          <button className="btn sm" onClick={() => d.go('write')}>Finish them</button>
        </div>
      )}
      {noId.length > 0 && mode === 'file' && (
        <div className="callout error stack" style={{ marginBottom: 12, gap: 10 }}>
          <span>
            {noId.length} pupil{noId.length === 1 ? ' has' : 's have'} no School ID, so iSAMS cannot match {noId.length === 1 ? 'that row' : 'those rows'}.
            Type {noId.length === 1 ? 'it' : 'them'} here, or drop a class list with the School ID column anywhere in the app; pupils are matched by name and the IDs filled in.
          </span>
          <div className="idfix">
            {noId.map((p) => (
              <label key={p.id}>
                <span>{fullName(p)}</span>
                <Commit value="" placeholder="School ID" onCommit={(v) => v.trim() && db.pupils.update(p.id, { isamsId: v.trim() })} />
              </label>
            ))}
          </div>
        </div>
      )}

      {mode === 'file' ? (
        <div className="stack">
          {cfg.template ? (
            <div className="card stack">
              <div className="spread">
                <h2>Layout: your iSAMS template</h2>
                <button className="btn sm" onClick={() => set({ template: undefined })}>Stop using the template</button>
              </div>
              <p className="muted small">Exports follow <b>{cfg.template.name}</b> column for column. To change it, drop a different template file anywhere in the app.</p>
            </div>
          ) : (
          <div className="card stack">
            <h2>Layout</h2>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
              <Field label="Heading for the ID column"><Commit value={cfg.idHeader} onCommit={(v) => set({ idHeader: v || 'School ID' })} /></Field>
              <Field label="Heading for the comment column"><Commit value={cfg.commentHeader} onCommit={(v) => set({ commentHeader: v || 'Comment' })} /></Field>
              <div className="stack" style={{ gap: 6, justifyContent: 'flex-end' }}>
                <label className="check small"><input type="checkbox" checked={cfg.includeNames} onChange={(e) => set({ includeNames: e.target.checked })} /> Include name, set and subject</label>
                <label className="check small"><input type="checkbox" checked={cfg.includeGrades} onChange={(e) => set({ includeGrades: e.target.checked })} /> Include grades</label>
              </div>
            </div>
            <p className="muted small">Set the headings to match the template your school's iSAMS import expects; the app remembers them. Better still, drop the school's upload template file anywhere in the app and exports will follow it exactly.</p>
          </div>
          )}
          <div className="tablewrap" style={{ maxHeight: 360 }}>
            <table>
              <thead><tr>{table.headers.map((h) => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>
                {table.rows.slice(0, 50).map((r, i) => (
                  <tr key={i}>{r.map((c, j) => <td key={j} className={j === r.length - 1 ? 'small' : ''}>{j === r.length - 1 && c.length > 140 ? `${c.slice(0, 140)}…` : c}</td>)}</tr>
                ))}
              </tbody>
            </table>
            {!table.rows.length && <div className="empty">No reports to export with these choices.</div>}
          </div>
          <div className="spread">
            <span className="muted small">
              {table.rows.length} report{table.rows.length === 1 ? '' : 's'} for {cycle.name}{groupId ? `, ${d.groupMap.get(groupId)?.name}` : ''}{noId.length ? `; ${noId.length} without a School ID` : table.rows.length ? ', every one with a School ID' : ''}.
            </span>
            <div className="row">
              <button className="btn" disabled={!table.rows.length} onClick={() => { downloadCsv(table.headers, table.rows, `${stem}.csv`); d.toast(`Saved ${stem}.csv to your downloads`); }}><Icon name="up" /> Download CSV</button>
              <button className="btn primary" disabled={!table.rows.length} onClick={async () => { await downloadXlsx(table.headers, table.rows, `${stem}.xlsx`); d.toast(`Saved ${stem}.xlsx to your downloads`); }}><Icon name="up" /> Download Excel</button>
            </div>
          </div>
        </div>
      ) : (
        <div className="tablewrap">
          <div className="spread" style={{ padding: '10px 16px', borderBottom: '1px solid var(--line)' }}>
            <span className="muted small">{list.filter((r) => r.copied).length} of {list.length} copied. Open the same set in iSAMS and work down the list.</span>
            <button className="btn ghost sm" onClick={() => db.reports.bulkPut(list.map((r) => ({ ...r, copied: false })))}>Reset ticks</button>
          </div>
          {list.map((r) => {
            const p = d.pupilMap.get(r.pupilId)!;
            return (
              <div key={r.id} className={`copyrow ${r.copied ? 'done' : ''}`}>
                <div>
                  <b style={{ fontWeight: 600 }}>{fullName(p)}</b>
                  <div className="muted small">{d.groupMap.get(r.groupId)?.name}{p.isamsId ? ` · ${p.isamsId}` : ''}</div>
                  <div className="muted small">{Object.entries(r.grades).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(' · ')}</div>
                </div>
                <p>{r.text}</p>
                <button className={`btn sm ${r.copied ? '' : 'primary'}`} onClick={async () => { await copyText(r.text.trim()); await db.reports.update(r.id, { copied: true }); d.toast(`Copied ${fullName(p)}`); }}>
                  <Icon name={r.copied ? 'check' : 'copy'} size={14} /> {r.copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            );
          })}
          {!list.length && <div className="empty">No reports to copy with these choices.</div>}
        </div>
      )}
    </div>
  );
}
