import { useMemo, useState } from 'react';
import { db, saveSettings } from '../db';
import { buildExport, downloadCsv, downloadXlsx } from '../lib/isams';
import { cycleLabel, fullName, type ExportCfg } from '../types';
import { byName, Commit, copyText, Field, Icon, Seg, useData } from '../ui';
import { closedOn } from './Cycle';
import { TemplateFiles } from './Template';

export function ExportPage() {
  const d = useData();
  const [mode, setMode] = useState<'isams' | 'file' | 'copy'>(d.templates.length ? 'isams' : 'file');
  const [cycleId, setCycleId] = useState(d.current?.id ?? d.cycles[0]?.id ?? '');
  const [groupId, setGroupId] = useState('');
  const cfg = d.settings.exportCfg;
  const set = (patch: Partial<ExportCfg>) => saveSettings({ exportCfg: { ...cfg, ...patch } });
  const cycle = d.cycleMap.get(cycleId) ?? d.current ?? d.cycles[0];
  const templates = d.templates.filter((t) => t.cycleId === cycle?.id);
  const elsewhere = d.templates.filter((t) => t.cycleId !== cycle?.id && d.cycleMap.has(t.cycleId));

  const reports = useMemo(
    () => d.reports.filter((r) => r.mine && r.cycleId === cycle?.id && r.groupId && (!groupId || r.groupId === groupId) && d.groupMap.has(r.groupId)),
    [d.reports, cycle?.id, groupId, d.groupMap],
  );
  const table = useMemo(() => buildExport(reports, d.pupilMap, d.groupMap, cfg, cycle?.name ?? ''), [reports, d.pupilMap, d.groupMap, cfg, cycle?.name]);
  const notFinal = reports.filter((r) => r.status !== 'final').length;
  const noId = reports.filter((r) => r.status === 'final' && !d.pupilMap.get(r.pupilId)?.isamsId).length;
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
        <p>Three routes back into iSAMS: the report template you downloaded from iSAMS, filled in for upload; a file keyed on School ID for the report import; or a copy-through list for pasting each comment into the iSAMS report editor.</p>
      </header>

      <div className="row" style={{ marginBottom: 14 }}>
        <Seg value={mode} onChange={setMode} options={[['isams', 'iSAMS template'], ['file', 'Other file'], ['copy', 'Copy one by one']]} />
        <select value={cycle.id} onChange={(e) => setCycleId(e.target.value)}>
          {d.cycles.map((c) => <option key={c.id} value={c.id}>{cycleLabel(c)}</option>)}
        </select>
        {mode !== 'isams' && (
          <>
            <select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
              <option value="">All my sets</option>
              {d.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
            <label className="check small"><input type="checkbox" checked={cfg.finalOnly} onChange={(e) => set({ finalOnly: e.target.checked })} /> Final reports only</label>
          </>
        )}
      </div>

      {cycle.closed && (
        <div className="callout" style={{ marginBottom: 12 }}>
          {closedOn(cycle)}. Its reports can still be exported or copied from here, but its iSAMS files are kept as a record and no longer filled. To send anything more to iSAMS for {cycle.name}, reopen it under Settings.
        </div>
      )}
      {notFinal > 0 && mode !== 'isams' && <div className="callout warn" style={{ marginBottom: 12 }}>{notFinal} report{notFinal === 1 ? ' is' : 's are'} not yet marked final{cfg.finalOnly ? ' and will be left out' : ''}.</div>}
      {noId > 0 && mode === 'file' && <div className="callout error" style={{ marginBottom: 12 }}>{noId} pupil{noId === 1 ? ' has' : 's have'} no School ID, so iSAMS cannot match those rows. Re-import the class list with the School ID column, or add the IDs under Pupils.</div>}

      {mode === 'isams' ? (
        <div className="stack">
          {templates.length > 0 && <TemplateFiles cycle={cycle} templates={templates} locked={!!cycle.closed} />}
          {!templates.length && (
            <div className="empty card">
              <h2>No iSAMS template for {cycle.name}</h2>
              <p>Download the report template for this cycle from iSAMS and drop it anywhere in the app. The app saves its pupils and, when your reports are final, fills in that same file for you to upload.</p>
              {elsewhere.length > 0 && (
                <p className="small">Templates are saved for {[...new Set(elsewhere.map((t) => d.cycleMap.get(t.cycleId)!.name))].join(', ')}; choose that cycle above.</p>
              )}
            </div>
          )}
        </div>
      ) : mode === 'file' ? (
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
            <span className="muted small">{table.rows.length} reports</span>
            <div className="row">
              <button className="btn" disabled={!table.rows.length} onClick={() => downloadCsv(table.headers, table.rows, `${stem}.csv`)}><Icon name="up" /> Download CSV</button>
              <button className="btn primary" disabled={!table.rows.length} onClick={() => downloadXlsx(table.headers, table.rows, `${stem}.xlsx`)}><Icon name="up" /> Download Excel</button>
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
