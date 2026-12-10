import { useEffect, useMemo, useRef, useState } from 'react';
import { db, importedCycle, saveSettings } from '../db';
import { importReports, importRoster } from '../lib/importer';
import { autoMap, classify, parseFile, parseText, signature, TARGET_LABEL, toRows, type Sheet, type Target } from '../lib/isams';
import { isDocument, readDocument, type Line } from '../lib/docs';
import { looksLikeGradeSheet } from '../lib/grades';
import { looksLikeNotes, tableSheet } from '../lib/segment';
import { tabbedLines } from '../lib/learn';
import { imageFromClipboard, readImage, type ReadRow } from '../lib/ocr';
import { cycleLabel, KIND_LABEL, type Kind } from '../types';
import { Field, Icon, Seg, useData } from '../ui';
import { readTemplate, type ParsedTemplate } from '../lib/xlsxTemplate';
import { DocumentReview } from './Document';
import { ScreenshotReview } from './Screenshot';
import { TemplateReview } from './Template';

type What = 'roster' | 'reports';

export function ImportPage() {
  const d = useData();
  const [what, setWhat] = useState<What>('roster');
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [mapping, setMapping] = useState<Record<string, Target>>({});
  const [remembered, setRemembered] = useState(false);
  const [paste, setPaste] = useState('');
  const [error, setError] = useState('');
  const [results, setResults] = useState<string[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  const setResult = (m: string) => m && setResults((r) => [...r, m]);
  const [isams, setIsams] = useState<{ name: string; bytes: ArrayBuffer; parsed: ParsedTemplate } | null>(null);
  const [written, setWritten] = useState<{ cycleId: string; groupId: string } | null>(null);
  const [verdict, setVerdict] = useState('');
  const [tpl, setTpl] = useState<Sheet | null>(null);
  const [kind, setKind] = useState<Kind>('subject');
  const [defaultSet, setDefaultSet] = useState('');
  const [subject, setSubject] = useState('');
  const [cycleChoice, setCycleChoice] = useState('');
  const [newName, setNewName] = useState('');
  const [tplId, setTplId] = useState('');
  const [mine, setMine] = useState<'all' | 'none' | 'byName'>('all');

  const open = (s: Sheet, m: Record<string, Target>, as: What, why: string, saved = false) => {
    setTpl(null);
    setSheet(s);
    setMapping(m);
    setRemembered(saved);
    setWhat(as);
    setVerdict(why);
    setCycleChoice(Object.values(m).includes('cycle') ? '@column' : d.current?.id ?? '@new');
  };
  const load = (s: Sheet) => {
    setError('');
    if (!s.headers.length) return setError(`${s.name} has nothing in it that could be read.`);
    const saved = d.settings.mappings[signature(s.headers)] as Record<string, Target> | undefined;
    const m = saved ?? autoMap(s.headers);
    const c = classify(s, m);
    if (c.kind === 'template') {
      setMapping(m);
      setVerdict(c.why);
      return setTpl(s);
    }
    if (!s.rows.length) return setError(`${s.name} has headings but no rows, and does not look like an upload template.`);
    const label = { reports: 'reports', grades: 'grades for reports', roster: 'a class list', unknown: '' }[c.kind];
    // A whole-school grade export (one row per pupil per subject) is colleagues' grades: they build each pupil's
    // academic picture for tutor and houseparent reports.
    const subjectCol = s.headers.findIndex((h) => m[h] === 'subject');
    const subjects = subjectCol < 0 ? 0 : new Set(s.rows.map((r) => (r[subjectCol] ?? '').trim().toLowerCase()).filter(Boolean)).size;
    const school = c.kind === 'grades' && subjects > 1;
    if (school) {
      setKind('subject');
      setMine('none');
    }
    open(s, m, c.kind === 'roster' || c.kind === 'unknown' ? 'roster' : 'reports',
      school
        ? `This looks like a grade export across ${subjects} subjects: ${c.why}. They are filed as colleagues' grades, which build each pupil's academic picture for tutor and houseparent reports.`
        : label ? `This looks like ${label}: ${c.why}.` : `Could not tell what this is (${c.why}); match the columns below.`,
      !!saved);
  };
  const [shot, setShot] = useState<{ url: string; rows: ReadRow[] } | null>(null);
  const [reading, setReading] = useState<number | null>(null);
  const [doc, setDoc] = useState<{ name: string; lines: Line[] } | null>(null);
  const readShot = async (img: Blob) => {
    setError('');
    setReading(0);
    try {
      const rows = await readImage(img, setReading);
      setShot({ url: URL.createObjectURL(img), rows });
    } catch (e) {
      setError(`Could not read that image: ${(e as Error).message}`);
    }
    setReading(null);
  };
  const pasteButton = async () => {
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) return readShot(await item.getType(type));
      }
      setError('There is no image on the clipboard. Take the screenshot to the clipboard first, then paste.');
    } catch {
      setError('The browser would not allow reading the clipboard. Click this page and press Ctrl or Cmd with V instead.');
    }
  };
  // Pasting an image anywhere on this page reads it as a class list.
  useEffect(() => {
    const h = (e: ClipboardEvent) => {
      const img = imageFromClipboard(e.clipboardData);
      if (!img || sheet || shot || doc) return;
      e.preventDefault();
      readShot(img);
    };
    document.addEventListener('paste', h);
    return () => document.removeEventListener('paste', h);
  });
  // Take files dropped anywhere in the app, one at a time, whenever this screen is free.
  const taking = useRef<File | null>(null);
  const [opening, setOpening] = useState(false);
  const idle = !sheet && !shot && !tpl && !doc && !isams && reading === null && !opening;
  useEffect(() => {
    const f = d.incoming[0];
    if (!idle || !f || taking.current === f) return;
    taking.current = f;
    setOpening(true); // holds the queue until this file is on screen
    d.takeIncoming();
    onFile(f).finally(() => setOpening(false));
  }); // eslint-disable-line
  const useTemplate = async () => {
    if (!tpl) return;
    await saveSettings({ exportCfg: { ...d.settings.exportCfg, template: { name: tpl.name, headers: tpl.headers, mapping } } });
    setResult(`${tpl.name} is now the layout for exports to iSAMS (${tpl.headers.length} columns).`);
    setTpl(null);
  };
  const onFile = async (f?: File) => {
    if (!f) return;
    if (f.type.startsWith('image/')) return readShot(f);
    try {
      // The report template iSAMS hands out is read whole, every sheet, and kept for filling in.
      if (/\.(xlsx|xlsm)$/i.test(f.name)) {
        const bytes = await f.arrayBuffer();
        const parsed = readTemplate(new Uint8Array(bytes));
        if (parsed) return setIsams({ name: f.name, bytes, parsed });
      }
      // Notes for this cycle, in Word, PDF or text: checked here, then filed on each pupil. The column matcher
      // would take them for report comments, so they go to the document reader whatever their layout.
      if (looksLikeNotes(f.name) && (isDocument(f.name) || /\.(txt|md)$/i.test(f.name)))
        return setDoc({ name: f.name, lines: isDocument(f.name) ? await readDocument(f) : tabbedLines(await f.text()) });
      if (isDocument(f.name)) {
        const lines = await readDocument(f);
        const table = tableSheet(lines, f.name);
        return table ? load(table) : setDoc({ name: f.name, lines });
      }
      load(await parseFile(f));
    } catch (e) {
      setFailed((x) => [...x, `Could not read ${f.name}: ${(e as Error).message}.`]);
    }
  };

  const has = (t: Target) => Object.values(mapping).includes(t);
  const rows = useMemo(() => (sheet ? toRows(sheet, mapping) : []), [sheet, mapping]);
  const named = has('fullName') || (has('forename') && has('surname'));
  // Pupils on rows without a set would arrive in no set, and there would be nothing to write against.
  const noSet = rows.filter((r) => !r.set.trim()).length;
  const problems: string[] = [];
  if (sheet) {
    if (!named && !has('isamsId')) problems.push('Match a column to the pupil name (or forename and surname).');
    if (what === 'roster' && !has('set') && !defaultSet.trim()) problems.push('There is no set column, so give the set a name below.');
    else if (what === 'roster' && noSet > 0 && !defaultSet.trim())
      problems.push(`${noSet} row${noSet === 1 ? ' has' : 's have'} nothing in the set column, so give ${noSet === 1 ? 'it' : 'them'} a set name below.`);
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
          const c = importedCycle(newName.trim(), !d.cycles.length, d.settings.templates.find((t) => t.id === tplId)?.limits);
          await db.cycles.add(c);
          cycleId = c.id;
        }
        msg = await importReports(rows, { kind, cycleId, defaultSubject: subject, mine, teacherName: d.settings.voice.teacherName });
      }
      await saveSettings({ mappings: { ...d.settings.mappings, [signature(sheet.headers)]: mapping } });
      setResult(`${sheet.name}: ${msg}`);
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
        <p>Drop any iSAMS export or screenshot anywhere in the app. It works out what the file is and which column is which, shows you before anything is saved, and remembers the layout so the next import of the same export is one click.</p>
      </header>

      {results.length > 0 && (
        <div className="callout ok" style={{ marginBottom: 16 }}>
          {results.map((r, i) => <div key={i}><b>Done.</b> {r}</div>)}
          {written ? (
            <><a href="#" onClick={(e) => { e.preventDefault(); d.go(`write?cycle=${written.cycleId}&group=${written.groupId}`); }}>Write these reports</a> · <a href="#" onClick={(e) => { e.preventDefault(); d.go('export'); }}>Export to iSAMS</a> · </>
          ) : null}
          <a href="#" onClick={(e) => { e.preventDefault(); d.go('pupils'); }}>See pupils and sets</a> · <a href="#" onClick={(e) => { e.preventDefault(); d.go('write'); }}>Go to writing</a>
        </div>
      )}
      {d.incoming.length > 0 && <div className="callout" style={{ marginBottom: 16 }}>{d.incoming.length} more file{d.incoming.length === 1 ? '' : 's'} waiting: {d.incoming.map((f) => f.name).join(', ')}. Each opens when you finish the one before.</div>}
      {failed.map((m) => <div key={m} className="callout error" style={{ marginBottom: 16 }}>{m}</div>)}
      {error && <div className="callout error" style={{ marginBottom: 16 }}>{error}</div>}

      {reading !== null ? (
        <div className="card stack">
          <h2>Reading the screenshot…</h2>
          <div className="progress"><i style={{ width: `${Math.max(4, reading * 100)}%` }} /></div>
          <p className="muted small">This happens on your device. The first time takes a few seconds longer while the reader loads.</p>
        </div>
      ) : shot ? (
        <ScreenshotReview url={shot.url} rows={shot.rows} onCancel={() => setShot(null)}
          onDone={(msg) => { setShot(null); setResult(`Screenshot: ${msg}`); }} />
      ) : isams ? (
        <TemplateReview key={isams.name} name={isams.name} bytes={isams.bytes} parsed={isams.parsed} onCancel={() => setIsams(null)}
          onDone={(msg, where) => { setIsams(null); setWritten(where); setResult(`${isams.name}: ${msg}`); }} />
      ) : doc ? (
        <DocumentReview key={doc.name} name={doc.name} lines={doc.lines} onCancel={() => setDoc(null)}
          onDone={(msg) => { setDoc(null); setResult(`${doc.name}: ${msg}`); }} />
      ) : tpl ? (
        <div className="card stack">
          <div className="spread">
            <div>
              <h2>This looks like an iSAMS upload template</h2>
              <span className="muted small">{tpl.name}: {verdict}.</span>
            </div>
            <button className="btn ghost sm" onClick={() => setTpl(null)}>Discard</button>
          </div>
          <p className="muted small">Use it as the layout for your exports and every file the app produces will have exactly these columns, in this order. Check what each column will be filled with.</p>
          <div>
            <div className="maprow" style={{ borderBottom: '1px solid var(--line)' }}><h3>Column in template</h3><span /><h3>Filled with</h3><span /></div>
            {tpl.headers.map((h, i) => (
              <div key={h + i} className="maprow">
                <div><code>{h}</code></div>
                <span className="muted"><Icon name="arrow" size={14} /></span>
                <select value={mapping[h] ?? 'ignore'} onChange={(e) => setMapping({ ...mapping, [h]: e.target.value as Target })}>
                  {(Object.keys(TARGET_LABEL) as Target[]).map((t) => <option key={t} value={t}>{t === 'ignore' ? 'Left blank' : t === 'grade' ? 'The grade with this heading' : TARGET_LABEL[t]}</option>)}
                </select>
                <span />
              </div>
            ))}
          </div>
          {!Object.values(mapping).includes('comment') && <div className="callout warn">No column is set to take the report comment.</div>}
          {!Object.values(mapping).includes('isamsId') && <div className="callout warn">No column is set to take the School ID, which iSAMS normally needs to match pupils.</div>}
          <div className="spread">
            {tpl.rows.length > 0
              ? <button className="btn ghost" onClick={() => open(tpl, mapping, 'roster', `Treating ${tpl.name} as a class list.`)}>It is a class list instead ({tpl.rows.length} rows)</button>
              : <span />}
            <button className="btn primary" onClick={useTemplate}>Use as my export layout</button>
          </div>
        </div>
      ) : !sheet ? (
        <div className="stack">
          <label className="drop">
            <input type="file" multiple accept=".csv,.tsv,.txt,.xlsx,.xls,.xlsm,.docx,.pdf,image/*" hidden onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ''; if (fs.length) d.addFiles(fs); }} />
            <Icon name="down" size={22} />
            <div style={{ fontWeight: 600, marginTop: 6 }}>Drop files anywhere in the app, or click to choose</div>
            <div className="muted small">The report template you download from iSAMS, class lists, grades, iSAMS report exports or a screenshot; several at once is fine. Old reports in Word, PDF or text go straight into My voice. A file of this term's notes, with "notes" in its name, opens here for you to check before each note is filed on its pupil. Files are read on this device and are not uploaded anywhere.</div>
          </label>
          <div className="card spread">
            <div>
              <h2>Or paste a screenshot of a class list</h2>
              <p className="muted small">Copy a screenshot of the list in iSAMS to the clipboard (on a Mac, Ctrl Cmd Shift 4), then press <kbd>⌘</kbd> <kbd>V</kbd> anywhere on this page. Names are read on this device and you check them before anything is saved.</p>
            </div>
            <button className="btn" onClick={pasteButton}><Icon name="copy" /> Paste screenshot</button>
          </div>
          <details>
            <summary className="muted small">Or paste rows copied from a spreadsheet or an iSAMS grid</summary>
            <div className="stack" style={{ marginTop: 8 }}>
              <textarea rows={5} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'School ID\tForename\tSurname\tSet\n…'} />
              <div><button className="btn" disabled={!paste.trim()} onClick={() => looksLikeGradeSheet(paste)
                ? setError("That is one pupil's grade summary rather than rows of a table. Open the pupil (in a tutor or house set on the Write screen, or under Pupils and sets) and use Paste grades from iSAMS there.")
                : load(parseText(paste))}>Read pasted rows</button></div>
            </div>
          </details>
          <div className="card stack">
            <h2>Your iSAMS report template</h2>
            <p className="muted small">Download the Excel template for the cycle from iSAMS and drop it here. The app reads every sheet: the pupils, the comment column and its length rule, and any grade columns with their allowed values. It saves the pupils and sets, holds your reports to the template’s limits, and when you are done fills in the same file for you to upload back to iSAMS. Dropping a later download, or a copy you edited in Excel, shows any differences for you to choose between.</p>
          </div>
          <div className="grid mt">
            <div className="card stack">
              <h2>Class lists</h2>
              <p className="muted small">From the Teaching or Student Manager module, export each set with School ID, forename, preferred name, surname, gender and set code. One file can hold several sets. Tutor group and house lists work the same way.</p>
            </div>
            <div className="card stack">
              <h2>Past reports</h2>
              <p className="muted small">Old reports you kept in Word, PDF or text: just drop them in. They are read for your style at once, with nothing to check or fill in, and shape every draft (see My voice). An iSAMS export of past reports with names and School IDs also files each one beside that pupil's next report.</p>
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
              <button className="btn ghost sm" onClick={() => setSheet(null)}>Skip this file</button>
            </div>
            {verdict && <div className={`callout ${verdict.startsWith('Could not') ? 'warn' : ''}`}>{verdict} Change it below if that is wrong.</div>}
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
              {what === 'roster' && (!has('set') || noSet > 0) && (
                <Field label="Name for this set" hint={has('set') ? `(for the ${noSet} row${noSet === 1 ? '' : 's'} with none)` : undefined}><input type="text" value={defaultSet} onChange={(e) => setDefaultSet(e.target.value)} placeholder="e.g. 9H2" /></Field>
              )}
              {what === 'reports' && (
                <>
                  <Field label="Report cycle">
                    <select value={cycleChoice} onChange={(e) => setCycleChoice(e.target.value)}>
                      {has('cycle') && <option value="@column">Use the cycle column in the file</option>}
                      {d.cycles.map((c) => <option key={c.id} value={c.id}>{cycleLabel(c)}</option>)}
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
