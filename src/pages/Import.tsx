import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { db, newCycle, saveSettings, today } from '../db';
import { guessKind, guessMine, guessSet, importReports, importRoster, planReports, planRoster, setOf } from '../lib/importer';
import {
  autoMap, classify, guessCycleName, guessDate, parseText, readSheets, sameCycle, setFromName, signature, TARGET_LABEL, toRows,
  type FileKind, type Sheet, type Target,
} from '../lib/isams';
import { isDocument, readDocument, type Line } from '../lib/docs';
import { pronounState } from '../lib/names';
import { tableSheet } from '../lib/segment';
import { imageFromClipboard, readImage, type ReadRow } from '../lib/ocr';
import { fullName, KIND_LABEL, type Kind, type Pupil } from '../types';
import { Field, Icon, Seg, useData } from '../ui';
import { DocumentReview } from './Document';
import { PronounReview } from './Pronouns';
import { ScreenshotReview } from './Screenshot';

type What = 'roster' | 'reports';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const names = (ps: Pupil[], max = 4) => ps.slice(0, max).map(fullName).join(', ') + (ps.length > max ? ` and ${ps.length - max} more` : '');

/** One line of "what will happen", ticked or flagged. */
function PlanLine({ warn, children }: { warn?: boolean; children: ReactNode }) {
  return (
    <li className={warn ? 'warn' : ''}>
      <Icon name={warn ? 'alert' : 'check'} size={14} />
      <span>{children}</span>
    </li>
  );
}

export function ImportPage() {
  const d = useData();
  const teacher = d.settings.voice.teacherName;
  const [what, setWhat] = useState<What>('roster');
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [fileKind, setFileKind] = useState<FileKind>('unknown');
  const [mapping, setMapping] = useState<Record<string, Target>>({});
  const [mapOpen, setMapOpen] = useState(false);
  const [remembered, setRemembered] = useState(false);
  const [paste, setPaste] = useState('');
  const [error, setError] = useState('');
  const [results, setResults] = useState<string[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  const setResult = (m: string) => m && setResults((r) => [...r, m]);
  const [verdict, setVerdict] = useState('');
  const [tpl, setTpl] = useState<Sheet | null>(null);
  const [kind, setKind] = useState<Kind>('subject');
  const [defaultSet, setDefaultSet] = useState('');
  const [subject, setSubject] = useState('');
  const [cycleChoice, setCycleChoice] = useState('');
  const [newName, setNewName] = useState('');
  const [tplId, setTplId] = useState('');
  const [mine, setMine] = useState<'all' | 'none' | 'byName'>('all');
  const [prune, setPrune] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [queue, setQueue] = useState<Sheet[]>([]);

  /** Show a spreadsheet for checking, with every choice filled in as well as the file allows. */
  const open = (s: Sheet, m: Record<string, Target>, as: What, fk: FileKind, why: string, saved = false) => {
    const rows = toRows(s, m);
    const hint = [s.tab, s.title, s.name].filter(Boolean).join(' · ');
    const hasCol = (t: Target) => Object.values(m).includes(t);
    const ex = { pupils: d.pupils, groups: d.groups };
    const cycleGuess = guessCycleName(s.tab, s.title, s.name);
    const known = cycleGuess ? d.cycles.find((c) => sameCycle(c.name, cycleGuess)) : undefined;
    // Past reports must never land in the current cycle by default, or they would go back to iSAMS as this cycle's.
    const cycle = hasCol('cycle') ? '@column' : known ? known.id : cycleGuess ? '@new'
      : fk === 'grades' && d.current ? d.current.id : !d.cycles.length ? '@new' : '';
    setTpl(null);
    setSheet(s);
    setMapping(m);
    setRemembered(saved);
    setWhat(as);
    setFileKind(fk);
    setVerdict(why);
    setKind(guessKind(rows, m, d.groups, hint));
    setSubject('');
    setPrune(false);
    setDefaultSet(as === 'roster' ? guessSet(rows, ex, hint) || setFromName(s.tab ?? '') || setFromName(s.name) : fk === 'grades' ? guessSet(rows, ex, hint) : '');
    setCycleChoice(cycle);
    setNewName(known ? '' : cycleGuess);
    setMine(fk === 'reports' ? guessMine(rows, teacher) : 'all');
    const named = hasCol('isamsId') || hasCol('fullName') || (hasCol('forename') && hasCol('surname'));
    setMapOpen(fk === 'unknown' || !named || (as === 'reports' && !hasCol('comment') && !hasCol('grade')));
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
    const label = { reports: 'Reports', grades: 'Grades for this cycle', roster: 'A class list', unknown: '' }[c.kind];
    open(s, m, c.kind === 'roster' || c.kind === 'unknown' ? 'roster' : 'reports', c.kind,
      label ? `${label}: ${c.why}.` : `Could not tell what this is (${c.why}). Match the columns below.`, !!saved);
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
  // Take files dropped anywhere in the app, and the further tabs of a workbook, one at a time whenever this screen is free.
  const taking = useRef<File | null>(null);
  const [opening, setOpening] = useState(false);
  const idle = !sheet && !shot && !tpl && !doc && reading === null && !opening;
  useEffect(() => {
    if (!idle) return;
    if (queue.length) {
      setQueue(queue.slice(1));
      load(queue[0]);
      return;
    }
    const f = d.incoming[0];
    if (!f || taking.current === f) return;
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
      if (isDocument(f.name)) {
        const lines = await readDocument(f);
        const table = tableSheet(lines, f.name);
        return table ? load(table) : setDoc({ name: f.name, lines });
      }
      const [first, ...rest] = await readSheets(f);
      if (rest.length) setQueue((q) => [...q, ...rest]);
      load(first);
    } catch (e) {
      setFailed((x) => [...x, `Could not read ${f.name}: ${(e as Error).message}.`]);
    }
  };

  const has = (t: Target) => Object.values(mapping).includes(t);
  const rows = useMemo(() => (sheet ? toRows(sheet, mapping) : []), [sheet, mapping]);
  const named = has('fullName') || (has('forename') && has('surname'));
  // Tutor and house lists can take their sets from the form or house column.
  const setColumn = has('set') || (kind === 'tutor' && has('form')) || (kind === 'house' && has('house'));
  const withText = rows.some((r) => r.comment.trim());

  const plan = useMemo(() => {
    if (!sheet || !rows.length) return null;
    const ex = { pupils: d.pupils, groups: d.groups, cycles: d.cycles, reports: d.reports };
    if (what === 'roster') return { roster: planRoster(rows, { kind, defaultSet, defaultSubject: subject, prune }, ex) };
    const cycleId = cycleChoice === '@column' ? '' : cycleChoice || '@none';
    return { reports: planReports(rows, { kind, cycleId, defaultSubject: subject, mine, teacherName: teacher, defaultSet }, ex) };
  }, [sheet, rows, what, kind, defaultSet, subject, prune, cycleChoice, mine, teacher, d.pupils, d.groups, d.cycles, d.reports]);

  const problems: string[] = [];
  if (sheet) {
    if (!named && !has('isamsId')) problems.push('Match a column to the pupil name (or forename and surname) under Columns.');
    if (what === 'roster' && !setColumn && !defaultSet.trim()) problems.push('There is no set column, so give the set a name.');
    if (what === 'reports' && !cycleChoice) problems.push('Choose the report cycle these belong to.');
    if (what === 'reports' && cycleChoice === '@new' && !newName.trim()) problems.push('Name the new report cycle.');
    if (what === 'reports' && cycleChoice === '@column' && !has('cycle')) problems.push('Match a column to the report cycle, or choose a cycle.');
    if (what === 'reports' && !has('comment') && !has('grade')) problems.push('Match at least a comment or a grade column under Columns.');
    if (what === 'reports' && mine === 'byName' && !teacher.trim()) problems.push('Set your name under My voice so your own reports can be recognised.');
  }
  const matched = Object.values(mapping).filter((t) => t !== 'ignore').length;
  const setMap = (h: string, t: Target) => {
    setMapping({ ...mapping, [h]: t });
    if (t === 'cycle') setCycleChoice('@column');
  };
  const cycleLabel = cycleChoice === '@column' ? 'the cycles named in the file'
    : cycleChoice === '@new' ? `a new cycle, ${newName.trim() || 'not yet named'}`
    : d.cycleMap.get(cycleChoice)?.name ?? '';
  const forNow = fileKind === 'grades' || cycleChoice === d.current?.id;
  const chosenSet = d.groups.find((g) => g.name.toLowerCase() === defaultSet.trim().toLowerCase());
  // An existing set already has its subject, so only ask when nothing else gives it.
  const askSubject = kind === 'subject' && !has('subject') && !(what === 'roster' ? !setColumn && chosenSet : chosenSet?.subject);

  const run = async () => {
    if (!sheet) return;
    setBusy(true);
    try {
      let msg: string;
      if (what === 'roster') msg = await importRoster(rows, { kind, defaultSet, defaultSubject: subject, prune });
      else {
        let cycleId = cycleChoice === '@column' ? '' : cycleChoice;
        if (cycleChoice === '@new') {
          const name = newName.trim();
          const c = newCycle(name, guessDate(name, today()), !d.cycles.length, d.settings.templates.find((t) => t.id === tplId)?.limits);
          await db.cycles.add(c);
          cycleId = c.id;
        }
        msg = await importReports(rows, { kind, cycleId, defaultSubject: subject, mine, teacherName: teacher, defaultSet });
      }
      await saveSettings({ mappings: { ...d.settings.mappings, [signature(sheet.headers)]: mapping } });
      setResult(`${sheet.name}: ${msg}`);
      setSheet(null);
      setPaste('');
    } catch (e) {
      setError(`Import failed: ${(e as Error).message}`);
    }
    setBusy(false);
  };

  const unsetPronouns = d.pupils.filter((p) => pronounState(p) === 'unset').length;
  const waiting = queue.length + d.incoming.length;

  return (
    <div className="page">
      <header>
        <h1>Import from iSAMS</h1>
        <p>Drop any iSAMS export anywhere in the app. It works out what the file is, shows you exactly what will change, and remembers the layout so the next export of the same kind is a single click.</p>
      </header>

      {results.length > 0 && (
        <div className="callout ok stack" style={{ marginBottom: 16, gap: 8 }}>
          <div>{results.map((r, i) => <div key={i}><b>Done.</b> {r}</div>)}</div>
          <div className="row">
            {unsetPronouns > 0 && <button className="btn sm primary" onClick={() => setReviewing(true)}>Choose pronouns for {plural(unsetPronouns, 'pupil')}</button>}
            {d.groups.length > 0 && <button className="btn sm" onClick={() => d.go('write')}>Start writing <Icon name="arrow" size={13} /></button>}
            <button className="btn sm ghost" onClick={() => d.go('pupils')}>See pupils and sets</button>
            <button className="btn sm ghost" onClick={() => setResults([])}>Clear</button>
          </div>
        </div>
      )}
      {waiting > 0 && <div className="callout" style={{ marginBottom: 16 }}>{plural(waiting, 'more file')} waiting: {[...queue.map((s) => s.name), ...d.incoming.map((f) => f.name)].join(', ')}. Each opens when you finish the one before.</div>}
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
              ? <button className="btn ghost" onClick={() => open(tpl, mapping, 'roster', 'roster', `Treating ${tpl.name} as a class list.`)}>It is a class list instead ({tpl.rows.length} rows)</button>
              : <span />}
            <button className="btn primary" onClick={useTemplate}>Use as my export layout</button>
          </div>
        </div>
      ) : !sheet ? (
        <Start pasteButton={pasteButton} paste={paste} setPaste={setPaste} readPaste={() => load(parseText(paste))} />
      ) : (
        <div className="stack">
          <div className="card stack">
            <div className="spread" style={{ alignItems: 'flex-start' }}>
              <div>
                <h2>{sheet.name}</h2>
                <span className="muted small">{verdict} {remembered && <span className="pill ok"><Icon name="spark" size={12} /> Same layout as last time</span>}</span>
              </div>
              <button className="btn ghost sm" onClick={() => setSheet(null)}>Skip this file</button>
            </div>
            <div className="row">
              <span className="small" style={{ fontWeight: 500 }}>Read it as</span>
              <Seg value={what} onChange={setWhat} options={[['roster', 'A class list'], ['reports', 'Reports and grades']]} />
            </div>

            {plan && (
              <div>
                <h3 style={{ marginBottom: 8 }}>What will happen</h3>
                <ul className="plan">
                  <PupilLine pupils={(plan.roster ?? plan.reports)!.pupils} added={(plan.roster ?? plan.reports)!.added} unexpected={what === 'reports'} />
                  {plan.roster && <RosterLines plan={plan.roster} kind={kind} prune={prune} setPrune={setPrune} />}
                  {plan.reports && cycleChoice && (
                    <>
                      <PlanLine>
                        {fileKind === 'grades' && !withText
                          ? <>Grades for {plural(rows.length, 'pupil')} go into {cycleLabel}: {plan.reports.merged} into reports already here, {plan.reports.created} start new ones.</>
                          : <>{plural(plan.reports.created + plan.reports.merged, `${KIND_LABEL[kind].toLowerCase()} report`)} into {cycleLabel}{plan.reports.merged ? `, ${plan.reports.merged} of them merged with reports already here` : ''}{mine === 'byName' ? `; ${plan.reports.mine} yours, ${rows.length - plan.reports.skipped - plan.reports.mine} by colleagues` : mine === 'none' ? ', all by colleagues' : withText ? ', all yours' : ''}.</>}
                        {plan.reports.cycles.length > 0 && <> New cycle{plan.reports.cycles.length === 1 ? '' : 's'}: {plan.reports.cycles.map((c) => c.name).join(', ')}.</>}
                      </PlanLine>
                      {plan.reports.kept > 0 && <PlanLine>{plural(plan.reports.kept, 'report')} you have already written here keep your text; the file's version is not used.</PlanLine>}
                      {plan.reports.skipped > 0 && <PlanLine warn>{plural(plan.reports.skipped, 'row')} with no cycle will be skipped.</PlanLine>}
                      {forNow && mine !== 'none' && plan.reports.mine > plan.reports.inSets && (
                        <PlanLine warn>
                          {plural(plan.reports.mine - plan.reports.inSets, 'row')} will not sit in any of your sets, so {plan.reports.mine - plan.reports.inSets === 1 ? 'it' : 'they'} will not show when writing or exporting
                          {plan.reports.unknownSets.length > 0 && <> (set codes in the file: {plan.reports.unknownSets.slice(0, 5).join(', ')})</>}. Choose the set below.
                        </PlanLine>
                      )}
                    </>
                  )}
                </ul>
              </div>
            )}

            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
              {what === 'reports' && (
                <Field label="Report cycle">
                  <select value={cycleChoice} onChange={(e) => setCycleChoice(e.target.value)} style={{ borderColor: cycleChoice ? undefined : '#e2b560' }}>
                    {!cycleChoice && <option value="" disabled>Choose…</option>}
                    {has('cycle') && <option value="@column">The cycle column in the file</option>}
                    {d.cycles.map((c) => <option key={c.id} value={c.id}>{c.name}{c.id === d.current?.id ? ' (current)' : ''}</option>)}
                    <option value="@new">A new cycle…</option>
                  </select>
                </Field>
              )}
              {what === 'reports' && cycleChoice === '@new' && <Field label="Cycle name"><input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Summer 2026" /></Field>}
              {what === 'reports' && cycleChoice === '@new' && d.settings.templates.length > 0 && (
                <Field label="Limits template">
                  <select value={tplId} onChange={(e) => setTplId(e.target.value)}>
                    <option value="">No template</option>
                    {d.settings.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </Field>
              )}
              <Field label="Report type">
                <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
                  {(Object.keys(KIND_LABEL) as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                </select>
              </Field>
              {askSubject && (
                <Field label="Subject" hint="(no subject column)"><input type="text" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. History" /></Field>
              )}
              {what === 'roster' && !setColumn && (
                <Field label="Name for this set">
                  <input type="text" list="setnames" value={defaultSet} onChange={(e) => setDefaultSet(e.target.value)} placeholder="e.g. 9H2" style={{ borderColor: defaultSet.trim() ? undefined : '#e2b560' }} />
                  <datalist id="setnames">{d.groups.map((g) => <option key={g.id} value={g.name} />)}</datalist>
                </Field>
              )}
              {what === 'reports' && forNow && d.groups.length > 0 && (!setColumn || (plan?.reports?.unknownSets.length ?? 0) > 0) && (
                <Field label={setColumn ? 'Set for codes not among yours' : 'Your set'}>
                  <select value={defaultSet} onChange={(e) => setDefaultSet(e.target.value)} style={{ borderColor: defaultSet || !plan?.reports?.mine ? undefined : '#e2b560' }}>
                    <option value="">None of my sets</option>
                    {d.groups.map((g) => <option key={g.id} value={g.name}>{g.name}</option>)}
                  </select>
                </Field>
              )}
              {what === 'reports' && withText && (
                <Field label="Who wrote these?">
                  <select value={mine} onChange={(e) => setMine(e.target.value as typeof mine)}>
                    <option value="all">I wrote all of them</option>
                    <option value="none">Colleagues wrote them</option>
                    {has('author') && <option value="byName">Mixed; mine are the ones with my name</option>}
                  </select>
                </Field>
              )}
            </div>

            {problems.map((p) => <div key={p} className="callout warn">{p}</div>)}
            <div className="spread">
              <span className="muted small">Nothing is saved until you press Import. Pupils are matched by School ID, then by name, and an import never overwrites text you have written here.</span>
              <button className="btn primary" disabled={busy || problems.length > 0 || !rows.length} onClick={run}>
                Import {what === 'roster' ? plural(rows.length, 'pupil') : plural(rows.length, 'row')}
              </button>
            </div>
          </div>

          <div className="card stack">
            <h2>First rows, as they will be read</h2>
            <div className="tablewrap" style={{ maxHeight: 240 }}>
              <table>
                <thead><tr><th>School ID</th><th>Pupil</th>{what === 'roster' && <th>Pronouns</th>}<th>Set</th>{what === 'reports' && <><th>Cycle</th><th>Grades</th><th>Comment</th></>}</tr></thead>
                <tbody>
                  {rows.slice(0, 6).map((r, i) => (
                    <tr key={i}>
                      <td>{r.isamsId}</td>
                      <td>{r.forename} {r.surname}{r.preferred ? ` (${r.preferred})` : ''}</td>
                      {what === 'roster' && <td>{r.gender === 'm' ? 'he' : r.gender === 'f' ? 'she' : r.gender === 'x' ? 'they' : 'from the name'}</td>}
                      <td>{setOf(r, kind) || defaultSet}</td>
                      {what === 'reports' && <>
                        <td>{cycleChoice === '@column' ? r.cycle : cycleLabel}</td>
                        <td className="small">{Object.entries(r.grades).map(([k, v]) => `${k} ${v}`).join(', ')}</td>
                        <td className="small muted">{r.comment.slice(0, 90)}{r.comment.length > 90 ? '…' : ''}</td>
                      </>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <details className="card fold" open={mapOpen} onToggle={(e) => setMapOpen((e.currentTarget as HTMLDetailsElement).open)}>
            <summary>
              <h2>Columns</h2>
              <span className="muted small">{matched} of {sheet.headers.length} read{remembered ? ', as last time' : ' automatically'}. Open to change how a column is read.</span>
            </summary>
            <div>
              <div className="maprow" style={{ borderBottom: '1px solid var(--line)' }}><h3>Column in file</h3><span /><h3>Becomes</h3><h3>Example</h3></div>
              {sheet.headers.map((h, i) => (
                <div key={h + i} className="maprow" style={{ opacity: mapping[h] === 'ignore' ? 0.6 : 1 }}>
                  <div><code>{h}</code></div>
                  <span className="muted"><Icon name="arrow" size={14} /></span>
                  <select value={mapping[h] ?? 'ignore'} onChange={(e) => setMap(h, e.target.value as Target)}>
                    {(Object.keys(TARGET_LABEL) as Target[]).map((t) => <option key={t} value={t}>{TARGET_LABEL[t]}</option>)}
                  </select>
                  <span className="eg">{sheet.rows.find((r) => r[i])?.[i] ?? ''}</span>
                </div>
              ))}
            </div>
          </details>
        </div>
      )}
      {reviewing && <PronounReview onClose={() => setReviewing(false)} />}
    </div>
  );
}

function PupilLine({ pupils, added, unexpected }: { pupils: Pupil[]; added: Pupil[]; unexpected: boolean }) {
  const known = pupils.length - added.length;
  if (!added.length) return <PlanLine>{plural(pupils.length, 'pupil')}, all already on file.</PlanLine>;
  if (!known) return <PlanLine>{plural(added.length, 'new pupil')}: {names(added)}.</PlanLine>;
  return (
    <PlanLine warn={unexpected}>
      {plural(pupils.length, 'pupil')}: {known} already on file, {added.length} new ({names(added)})
      {unexpected ? '. Pupils who are not yet on your lists are added; if these are already here under another name, correct them under Pupils afterwards.' : '.'}
    </PlanLine>
  );
}

function RosterLines({ plan, kind, prune, setPrune }: { plan: ReturnType<typeof planRoster>; kind: Kind; prune: boolean; setPrune: (v: boolean) => void }) {
  const leaving = plan.sets.flatMap((s) => s.leaving);
  const unset = plan.pupils.filter((p) => pronounState(p) === 'unset').length;
  const noId = plan.pupils.filter((p) => !p.isamsId.trim()).length;
  const shown = plan.sets.slice(0, 6);
  return (
    <>
      {plan.sets.length > 0 && (
        <PlanLine>
          {plan.sets.length === 1 ? 'Set' : 'Sets'}:{' '}
          {shown.map((s, i) => (
            <span key={s.name}>{i > 0 && ', '}<b>{s.name}</b> {s.isNew ? `(new ${KIND_LABEL[kind].toLowerCase()} set, ${s.size})` : s.joining ? `(${s.joining} join)` : '(no change)'}</span>
          ))}
          {plan.sets.length > shown.length && ` and ${plan.sets.length - shown.length} more`}.
        </PlanLine>
      )}
      {leaving.length > 0 && (
        <li className="warn">
          <Icon name="alert" size={14} />
          <label className="check" style={{ alignItems: 'flex-start' }}>
            <input type="checkbox" checked={prune} onChange={(e) => setPrune(e.target.checked)} style={{ marginTop: 3 }} />
            <span>Take {plural(leaving.length, 'pupil')} who {leaving.length === 1 ? 'is' : 'are'} not in this file off {plan.sets.length === 1 ? 'the set' : 'their sets'} ({names(leaving)}). Their reports and notes are kept.</span>
          </label>
        </li>
      )}
      {unset > 0 && <PlanLine>{plural(unset, 'pupil')} will need pronouns choosing; you can do that straight after.</PlanLine>}
      {noId > 0 && <PlanLine warn>{plural(noId, 'pupil')} will have no School ID, which the upload file for iSAMS needs. A later list with the ID column fills them in by matching names.</PlanLine>}
    </>
  );
}

/** The import screen before a file is chosen: where things stand in the round trip, and the ways in. */
function Start(props: { pasteButton: () => void; paste: string; setPaste: (v: string) => void; readPaste: () => void }) {
  const d = useData();
  const cur = d.current;
  const noId = d.pupils.filter((p) => !p.isamsId.trim()).length;
  const past = d.reports.filter((r) => r.text.trim() && r.status === 'final' && r.cycleId !== cur?.id);
  const graded = cur ? d.reports.filter((r) => r.mine && r.cycleId === cur.id && Object.values(r.grades).some(Boolean)).length : 0;
  const ready = cur ? d.reports.filter((r) => r.mine && r.cycleId === cur.id && r.groupId && r.status === 'final').length : 0;
  const template = d.settings.exportCfg.template;
  const steps: { ok: boolean; warn?: boolean; title: string; status: string; how: string; action?: ReactNode }[] = [
    {
      ok: d.groups.length > 0, warn: noId > 0, title: 'Class lists',
      status: d.groups.length ? `${plural(d.groups.length, 'set')}, ${plural(d.pupils.length, 'pupil')}${noId ? `; ${noId} without a School ID` : ''}` : 'None yet',
      how: 'Export each set with School ID, forename, preferred name, surname, gender and set code. One file, or one tab per set, can hold several sets; tutor group and house lists work the same way.',
    },
    {
      ok: past.length > 0, title: 'Past reports',
      status: past.length ? `${plural(past.length, 'report')} across ${plural(new Set(past.map((r) => r.cycleId)).size, 'cycle')}` : 'None yet',
      how: 'Export earlier cycles with the comment, grades, subject, teacher and cycle name, or drop reports kept as Word or PDF. Your own teach the app your voice.',
    },
    {
      ok: graded > 0, title: "This cycle's grades and colleagues' reports",
      status: !cur ? 'Set up a cycle first' : graded ? `${plural(graded, 'pupil')} graded for ${cur.name}` : `None yet for ${cur.name}`,
      how: "Grades merge into the reports you are writing; colleagues' subject reports appear beside your tutor and housemaster reports.",
    },
    {
      ok: !!template, title: 'Upload template',
      status: template ? `Exports follow ${template.name}` : 'Not set; exports use the headings under Export',
      how: "Drop the blank file your school's iSAMS report import expects, and every export matches it column for column.",
    },
    {
      ok: ready > 0, title: 'Send reports back',
      status: cur ? (ready ? `${plural(ready, 'final report')} ready for ${cur.name}` : `No final reports yet for ${cur.name}`) : 'Nothing to send yet',
      how: 'A file keyed on School ID for the iSAMS report import, or a list to copy into the report editor one by one.',
      action: ready > 0 ? <button className="btn sm" onClick={() => d.go('export')}>Export <Icon name="arrow" size={13} /></button> : undefined,
    },
  ];
  return (
    <div className="stack">
      <label className="drop">
        <input type="file" multiple accept=".csv,.tsv,.txt,.xlsx,.xls,.xlsm,.docx,.pdf,image/*" hidden
          onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ''; d.addIncoming(fs); }} />
        <Icon name="down" size={22} />
        <div style={{ fontWeight: 600, marginTop: 6 }}>Drop files anywhere in the app, or click to choose</div>
        <div className="muted small">Class lists, past reports (spreadsheet, Word or PDF), grades, an iSAMS upload template or a screenshot; several at once is fine. Files are read on this device and are not uploaded anywhere.</div>
      </label>

      <div className="card stack">
        <h2>Your iSAMS round trip</h2>
        {steps.map((s) => (
          <div key={s.title} className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
            <span className={`pill ${s.ok ? (s.warn ? 'warn' : 'ok') : ''}`} style={{ marginTop: 2, width: 26, justifyContent: 'center', flex: 'none' }}>{s.ok ? <Icon name={s.warn ? 'alert' : 'check'} size={12} /> : '·'}</span>
            <div className="grow">
              <b style={{ fontWeight: 600 }}>{s.title}</b> <span className={`small ${s.warn ? '' : 'muted'}`}>· {s.status}</span>
              <div className="muted small">{s.how}</div>
            </div>
            {s.action}
          </div>
        ))}
      </div>

      <div className="card spread">
        <div>
          <h2>Or paste a screenshot of a class list</h2>
          <p className="muted small">Copy a screenshot of the list in iSAMS to the clipboard (on a Mac, Ctrl Cmd Shift 4), then press <kbd>⌘</kbd> <kbd>V</kbd> anywhere on this page. Names are read on this device and you check them before anything is saved.</p>
        </div>
        <button className="btn" onClick={props.pasteButton}><Icon name="copy" /> Paste screenshot</button>
      </div>
      <details>
        <summary className="muted small">Or paste rows copied from a spreadsheet or an iSAMS grid</summary>
        <div className="stack" style={{ marginTop: 8 }}>
          <textarea rows={5} value={props.paste} onChange={(e) => props.setPaste(e.target.value)} placeholder={'School ID\tForename\tSurname\tSet\n…'} />
          <div><button className="btn" disabled={!props.paste.trim()} onClick={props.readPaste}>Read pasted rows</button></div>
        </div>
      </details>
    </div>
  );
}
