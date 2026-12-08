import { useMemo, useState } from 'react';
import { db, newCycle, saveSettings } from '../db';
import { importReports, importRoster } from '../lib/importer';
import { autoMap, parseFile, parseText, signature, TARGET_LABEL, toRows, type Sheet, type Target } from '../lib/isams';
import { KIND_LABEL, type Kind } from '../types';
import { Field, Icon, Seg, useData } from '../ui';

type What = 'roster' | 'reports';

export function ImportPage() {
  const d = useData();
  const [what, setWhat] = useState<What>('roster');
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [mapping, setMapping] = useState<Record<string, Target>>({});
  const [remembered, setRemembered] = useState(false);
  const [over, setOver] = useState(false);
  const [paste, setPaste] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState('');
  const [kind, setKind] = useState<Kind>('subject');
  const [defaultSet, setDefaultSet] = useState('');
  const [subject, setSubject] = useState('');
  const [cycleChoice, setCycleChoice] = useState('');
  const [newName, setNewName] = useState('');
  const [tplId, setTplId] = useState('');
  const [mine, setMine] = useState<'all' | 'none' | 'byName'>('all');

  const load = (s: Sheet) => {
    if (!s.headers.length || !s.rows.length) return setError('That file has no rows that could be read.');
    const saved = d.settings.mappings[signature(s.headers)] as Record<string, Target> | undefined;
    setSheet(s);
    setMapping(saved ?? autoMap(s.headers));
    setRemembered(!!saved);
    setError('');
    setResult('');
    const m = saved ?? autoMap(s.headers);
    if (Object.values(m).includes('comment')) setWhat('reports');
    setCycleChoice(Object.values(m).includes('cycle') ? '@column' : d.current?.id ?? '@new');
  };
  const onFile = async (f?: File) => {
    if (!f) return;
    try {
      load(await parseFile(f));
    } catch (e) {
      setError(`Could not read that file: ${(e as Error).message}`);
    }
  };

  const has = (t: Target) => Object.values(mapping).includes(t);
  const rows = useMemo(() => (sheet ? toRows(sheet, mapping) : []), [sheet, mapping]);
  const named = has('fullName') || (has('forename') && has('surname'));
  const problems: string[] = [];
  if (sheet) {
    if (!named && !has('isamsId')) problems.push('Match a column to the pupil name (or forename and surname).');
    if (what === 'roster' && !has('set') && !defaultSet.trim()) problems.push('There is no set column, so give the set a name below.');
    if (what === 'reports' && cycleChoice === '@new' && !newName.trim()) problems.push('Name the report cycle these belong to.');
    if (what === 'reports' && cycleChoice === '@column' && !has('cycle')) problems.push('Match a column to the report cycle, or choose a cycle below.');
    if (what === 'reports' && !has('comment') && !has('grade')) problems.push('Match at least a comment or a grade column.');
    if (what === 'reports' && mine === 'byName' && !d.settings.voice.teacherName.trim()) problems.push('Set your name under My voice so your own reports can be recognised.');
  }
  const matched = Object.values(mapping).filter((t) => t !== 'ignore').length;

  const run = async () => {
    if (!sheet) return;
    try {
      let msg: string;
      if (what === 'roster') msg = await importRoster(rows, { kind, defaultSet, defaultSubject: subject });
      else {
        let cycleId = cycleChoice;
        if (cycleChoice === '@column') cycleId = '';
        if (cycleChoice === '@new') {
          const c = newCycle(newName.trim(), undefined, !d.cycles.length, d.settings.templates.find((t) => t.id === tplId)?.limits);
          await db.cycles.add(c);
          cycleId = c.id;
        }
        msg = await importReports(rows, { kind, cycleId, defaultSubject: subject, mine, teacherName: d.settings.voice.teacherName });
      }
      await saveSettings({ mappings: { ...d.settings.mappings, [signature(sheet.headers)]: mapping } });
      setResult(msg);
      setSheet(null);
      setPaste('');
    } catch (e) {
      setError(`Import failed: ${(e as Error).message}`);
    }
  };

  return (
    <div className="page">
      <header>
        <h1>Import from iSAMS</h1>
        <p>Export from iSAMS as CSV or Excel and drop the file here. The app works out which column is which, shows you before anything is saved, and remembers the layout so the next import of the same export is one click.</p>
      </header>

      {result && (
        <div className="callout ok" style={{ marginBottom: 16 }}>
          <b>Imported.</b> {result}{' '}
          <a href="#" onClick={(e) => { e.preventDefault(); d.go(what === 'roster' ? 'pupils' : 'write'); }}>{what === 'roster' ? 'See pupils and sets' : 'Go to writing'}</a>
        </div>
      )}
      {error && <div className="callout error" style={{ marginBottom: 16 }}>{error}</div>}

      {!sheet ? (
        <div className="stack">
          <label className={`drop ${over ? 'over' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); onFile(e.dataTransfer.files[0]); }}>
            <input type="file" accept=".csv,.tsv,.txt,.xlsx,.xls,.xlsm" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
            <Icon name="down" size={22} />
            <div style={{ fontWeight: 600, marginTop: 6 }}>Drop an iSAMS export here, or click to choose</div>
            <div className="muted small">CSV or Excel. The file is read on this device and is not uploaded anywhere.</div>
          </label>
          <details>
            <summary className="muted small">Or paste rows copied from a spreadsheet or an iSAMS grid</summary>
            <div className="stack" style={{ marginTop: 8 }}>
              <textarea rows={5} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'School ID\tForename\tSurname\tSet\n…'} />
              <div><button className="btn" disabled={!paste.trim()} onClick={() => load(parseText(paste))}>Read pasted rows</button></div>
            </div>
          </details>
          <div className="grid mt">
            <div className="card stack">
              <h2>Class lists</h2>
              <p className="muted small">From the Teaching or Student Manager module, export each set with School ID, forename, preferred name, surname, gender and set code. One file can hold several sets. Tutor group and house lists work the same way.</p>
            </div>
            <div className="card stack">
              <h2>Past reports</h2>
              <p className="muted small">From Reports, export previous cycles with the comment text, grades, subject, teacher and cycle name. Your own reports teach the app your voice; everything appears beside each new report.</p>
            </div>
            <div className="card stack">
              <h2>This cycle's grades and subject reports</h2>
              <p className="muted small">Grades merge into the reports you are writing. Colleagues' subject reports feed your tutor and housemaster reports. An import never overwrites text you have written here.</p>
            </div>
          </div>
        </div>
      ) : (
        <div className="stack">
          <div className="card stack">
            <div className="spread">
              <div>
                <h2>{sheet.name}</h2>
                <span className="muted small">{sheet.rows.length} rows · {sheet.headers.length} columns</span>
              </div>
              <button className="btn ghost sm" onClick={() => setSheet(null)}>Choose a different file</button>
            </div>
            <div className="row">
              <span className="small" style={{ fontWeight: 500 }}>This file contains</span>
              <Seg value={what} onChange={setWhat} options={[['roster', 'Class lists'], ['reports', 'Reports and grades']]} />
            </div>
          </div>

          <div className="card stack">
            <div className="spread">
              <h2>Match the columns</h2>
              <span className="pill ok"><Icon name="spark" size={12} /> {remembered ? 'Layout remembered from last time' : `${matched} of ${sheet.headers.length} matched automatically`}</span>
            </div>
            <div>
              <div className="maprow" style={{ borderBottom: '1px solid var(--line)' }}><h3>Column in file</h3><span /><h3>Becomes</h3><h3>Example</h3></div>
              {sheet.headers.map((h, i) => (
                <div key={h + i} className="maprow" style={{ opacity: mapping[h] === 'ignore' ? 0.6 : 1 }}>
                  <div><code>{h}</code></div>
                  <span className="muted"><Icon name="arrow" size={14} /></span>
                  <select value={mapping[h] ?? 'ignore'} onChange={(e) => setMapping({ ...mapping, [h]: e.target.value as Target })}>
                    {(Object.keys(TARGET_LABEL) as Target[]).map((t) => <option key={t} value={t}>{TARGET_LABEL[t]}</option>)}
                  </select>
                  <span className="eg">{sheet.rows.find((r) => r[i])?.[i] ?? ''}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="card stack">
            <h2>Details</h2>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
              <Field label="Report type">
                <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
                  {(Object.keys(KIND_LABEL) as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                </select>
              </Field>
              {kind === 'subject' && !has('subject') && (
                <Field label="Subject" hint="(no subject column)"><input type="text" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. History" /></Field>
              )}
              {what === 'roster' && !has('set') && (
                <Field label="Name for this set"><input type="text" value={defaultSet} onChange={(e) => setDefaultSet(e.target.value)} placeholder="e.g. 9H2" /></Field>
              )}
              {what === 'reports' && (
                <>
                  <Field label="Report cycle">
                    <select value={cycleChoice} onChange={(e) => setCycleChoice(e.target.value)}>
                      {has('cycle') && <option value="@column">Use the cycle column in the file</option>}
                      {d.cycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      <option value="@new">A new cycle…</option>
                    </select>
                  </Field>
                  {cycleChoice === '@new' && <Field label="Cycle name"><input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Summer 2026" /></Field>}
                  {cycleChoice === '@new' && d.settings.templates.length > 0 && (
                    <Field label="Limits template">
                      <select value={tplId} onChange={(e) => setTplId(e.target.value)}>
                        <option value="">No template</option>
                        {d.settings.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                      </select>
                    </Field>
                  )}
                  <Field label="Who wrote these?">
                    <select value={mine} onChange={(e) => setMine(e.target.value as typeof mine)}>
                      <option value="all">I wrote all of them</option>
                      <option value="none">Colleagues wrote them</option>
                      {has('author') && <option value="byName">Mixed; mine are the ones with my name</option>}
                    </select>
                  </Field>
                </>
              )}
            </div>
          </div>

          <div className="card stack">
            <h2>Check before importing</h2>
            {problems.map((p) => <div key={p} className="callout warn">{p}</div>)}
            <div className="tablewrap" style={{ maxHeight: 240 }}>
              <table>
                <thead><tr><th>School ID</th><th>Pupil</th><th>Pronouns</th><th>Set</th>{what === 'reports' && <><th>Cycle</th><th>Grades</th><th>Comment</th></>}</tr></thead>
                <tbody>
                  {rows.slice(0, 6).map((r, i) => (
                    <tr key={i}>
                      <td>{r.isamsId}</td>
                      <td>{r.forename} {r.surname}{r.preferred ? ` (${r.preferred})` : ''}</td>
                      <td>{r.gender === 'm' ? 'he' : r.gender === 'f' ? 'she' : '–'}</td>
                      <td>{r.set || defaultSet}</td>
                      {what === 'reports' && <>
                        <td>{r.cycle}</td>
                        <td className="small">{Object.entries(r.grades).map(([k, v]) => `${k} ${v}`).join(', ')}</td>
                        <td className="small muted">{r.comment.slice(0, 90)}{r.comment.length > 90 ? '…' : ''}</td>
                      </>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="spread">
              <span className="muted small">{rows.length} rows will be read. Pupils already on file are matched by School ID, then by name.</span>
              <button className="btn primary" disabled={problems.length > 0 || !rows.length} onClick={run}>Import {rows.length} row{rows.length === 1 ? '' : 's'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
