import { useMemo, useState } from 'react';
import { db, saveSettings, today } from '../db';
import { guessGender, pronounState } from '../lib/names';
import {
  andList,
  cycleFiles,
  downloadFilled,
  downloadName,
  fileLabel,
  findConflicts,
  findPupil,
  matchCycle,
  matchGroup,
  planExport,
  roundCycle,
  rowName,
  saveTemplate,
  templateKey,
  yearGroup,
  type SheetChoice,
} from '../lib/templates';
import type { ParsedTemplate } from '../lib/xlsxTemplate';
import { KIND_LABEL, type Cycle, type IsamsTemplate, type Kind, type TemplateField } from '../types';
import { Field, Icon, Seg, useData } from '../ui';

const day = (iso: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' }) =>
  iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' }) : '';
const stamp = (iso: string) => (iso ? `${day(iso, { day: 'numeric', month: 'short' })}${iso.length > 10 ? `, ${iso.slice(11, 16)}` : ''}` : '');
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const inWords = (n: number) => WORDS[n] ?? String(n);
const when = (ms: number) => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** "closes tomorrow", "closed 11 December" and so on, from the template's end date. */
export function closing(end: string): { text: string; level: '' | 'warn' | 'error' } {
  if (!end) return { text: '', level: '' };
  const n = Math.round((Date.parse(end) - Date.parse(today())) / 864e5);
  if (n < 0) return { text: `closed ${day(end)}`, level: 'error' };
  if (n === 0) return { text: 'closes today', level: 'error' };
  if (n === 1) return { text: 'closes tomorrow', level: 'warn' };
  return { text: `closes in ${n} days, ${day(end)}`, level: n <= 3 ? 'warn' : '' };
}

export function describeField(f: TemplateField): string {
  if (f.role === 'comment')
    return `the report${f.min || f.max ? `, ${f.min ? `${f.min}–` : 'up to '}${f.max || '∞'} characters` : ''}${f.required ? ', required' : ''}`;
  if (f.options.length) return `a grade from ${f.options.length > 12 ? `${f.options.slice(0, 12).join(', ')}…` : f.options.join(', ')}`;
  if (f.numeric) return `a number${f.numMin !== undefined || f.numMax !== undefined ? ` from ${f.numMin ?? '…'} to ${f.numMax ?? '…'}` : ''}`;
  return 'free text';
}

export function TemplateReview(props: {
  name: string;
  bytes: ArrayBuffer;
  parsed: ParsedTemplate;
  onCancel: () => void;
  onDone: (msg: string, where: { cycleId: string; groupId: string }) => void;
}) {
  const d = useData();
  const { parsed } = props;
  const { info } = parsed;
  const key = templateKey(info);
  const before = d.templates.find((t) => t.key === key);
  const year = yearGroup(info.cycleName);
  // The cycle it went to before; else the cycle holding another year group's file from the same round.
  const matched = matchCycle(info, d.cycles, d.templates);
  const round = roundCycle(info, d.templates, d.cycles);
  const [cycleId, setCycleId] = useState(() => (matched ?? round)?.id ?? '');
  const cycle = cycleId ? d.cycleMap.get(cycleId) : undefined;
  const othersIn = (c?: Cycle) => (c ? cycleFiles(d.templates, c.id).filter((t) => t.key !== key) : []);
  const others = othersIn(cycle);
  const [choices, setChoices] = useState<SheetChoice[]>(() =>
    parsed.sheets.map((s) => {
      const g = matchGroup(s, d.groups, before, othersIn((matched ?? round) && d.cycleMap.get((matched ?? round)!.id)));
      return { groupId: g?.id ?? '', name: g?.name ?? s.group, kind: s.kind, subject: g?.subject || s.subject };
    }),
  );
  const setChoice = (i: number, patch: Partial<SheetChoice>) => setChoices((c) => c.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const [pronouns, setPronouns] = useState<'guess' | 'm' | 'f'>('guess');
  const [useFile, setUseFile] = useState<Set<string>>(new Set());
  const stillOpen = !info.end || info.end >= today();
  const [makeCurrent, setMakeCurrent] = useState(stillOpen);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const shut = closing(info.end);

  const conflicts = useMemo(() => findConflicts(parsed, choices, cycle?.id, d.pupils, d.reports), [parsed, choices, cycle?.id, d.pupils, d.reports]);
  // How many reports the round comes to once this file joins it.
  const roundSize = others.length
    ? new Set(choices.flatMap((c, i) => [
        ...parsed.sheets[i].rows.map((r) => findPupil(r, d.pupils)?.id ?? rowName(r)),
        ...others.flatMap((t) => t.sheets.filter((x) => c.groupId && x.groupId === c.groupId).flatMap((x) => x.rows.map((r) => r.pupilId ?? ''))),
      ].filter(Boolean))).size
    : 0;

  // What each pupil's pronouns would be, and which of them the one choice for this file would decide.
  const people = useMemo(() => {
    const seen = new Map<string, { who: string; state: 'kept' | 'file' | 'm' | 'f' | 'unclear' }>();
    for (const s of parsed.sheets)
      for (const r of s.rows) {
        const id = r.isamsId || rowName(r);
        if (seen.has(id)) continue;
        const p = findPupil(r, d.pupils);
        if (p && pronounState(p) === 'confirmed') seen.set(id, { who: rowName(r), state: 'kept' });
        else if (r.gender) seen.set(id, { who: rowName(r), state: 'file' });
        else {
          const g = p && p.genderSrc === 'assumed' ? p.gender : guessGender(r.forename, r.preferred).gender;
          seen.set(id, { who: rowName(r), state: g === 'm' ? 'm' : g === 'f' ? 'f' : 'unclear' });
        }
      }
    return [...seen.values()];
  }, [parsed, d.pupils]);
  const open = people.filter((p) => p.state !== 'kept' && p.state !== 'file');
  const unclear = open.filter((p) => p.state === 'unclear');

  const problems: string[] = [];
  choices.forEach((c, i) => {
    if (!c.groupId && !c.name.trim()) problems.push(`Name the set for ${parsed.sheets[i].name}.`);
    if (c.kind === 'subject' && !c.subject.trim()) problems.push(`Give the subject for ${c.name || parsed.sheets[i].name}.`);
  });

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const res = await saveTemplate(parsed, props.name, props.bytes, { sheets: choices, pronouns, useFile, makeCurrent: makeCurrent || !!cycle?.current, cycleId }, d.settings.voice.teacherName || info.teacher);
      if (!d.settings.voice.teacherName.trim() && info.teacher) await saveSettings({ voice: { ...d.settings.voice, teacherName: info.teacher } });
      props.onDone(res.msg, { cycleId: res.cycleId, groupId: res.groupIds[0] ?? '' });
    } catch (e) {
      setError(`Could not save: ${(e as Error).message}`);
      setSaving(false);
    }
  };

  const pupilsN = new Set(parsed.sheets.flatMap((s) => s.rows.map((r) => r.isamsId || rowName(r)))).size;

  return (
    <div className="stack">
      <div className="card stack">
        <div className="spread">
          <div>
            <h2>iSAMS report template: {info.cycleName || props.name} {year && <span className="pill info">{year.label}</span>}</h2>
            <span className="muted small">
              {[info.teacher && `for ${info.teacher}`, info.downloaded && `downloaded ${stamp(info.downloaded)}`, props.name].filter(Boolean).join(' · ')}
            </span>
          </div>
          <button className="btn ghost sm" onClick={props.onCancel}>Discard</button>
        </div>
        <div className="row">
          {info.start && info.end && <span className="small">Writing window {day(info.start)} to {day(info.end)}</span>}
          {shut.text && <span className={`pill ${shut.level}`}>{shut.text}</span>}
          {info.printing && <span className="muted small">Printing {day(info.printing)}</span>}
        </div>
        {before && (
          <div className="callout">
            You loaded this template on {when(before.loadedAt)}.{' '}
            {before.info.stamp === info.stamp
              ? 'This is the same download, perhaps a copy edited in Excel. Anything in it that differs from the app is shown below for you to choose.'
              : before.info.downloaded && info.downloaded && info.downloaded < before.info.downloaded
                ? 'This is an older download than that one. Its text is offered below, but the newer file stays the one the app fills in.'
                : 'This is a newer download, so it replaces the old file as the one to fill in, carrying iSAMS’s latest versions of each report.'}
          </div>
        )}
        <div className="row">
          <label className="small" htmlFor="tpl-cycle">Save under</label>
          <select id="tpl-cycle" value={cycleId} onChange={(e) => setCycleId(e.target.value)}>
            {d.cycles.map((c) => {
              const files = othersIn(c);
              return <option key={c.id} value={c.id}>{c.name}{files.length ? ` (with ${andList(files.map(fileLabel))})` : ''}</option>;
            })}
            <option value="">A new cycle: {info.cycleName || props.name}{info.end ? `, due ${day(info.end)}` : ''}</option>
          </select>
          {!cycle?.current && (
            <label className="check small"><input type="checkbox" checked={makeCurrent} onChange={(e) => setMakeCurrent(e.target.checked)} /> Make it the current cycle</label>
          )}
        </div>
        {others.length > 0 ? (
          <div className="callout ok">
            {cycle!.name} already holds the iSAMS file{others.length === 1 ? '' : 's'} for the {andList(others.map(fileLabel))}. Saved there, {year ? `the ${year.label}` : 'these pupils'} join{year ? 's' : ''} the same set, so you write {others.length === 1 ? 'both' : `all ${inWords(others.length + 1)}`} year groups as one set of {roundSize} reports, and the Export screen fills each year group’s own file for upload.
          </div>
        ) : round && round.id !== cycleId ? (
          <div className="callout">
            The file for the {andList(othersIn(round).map(fileLabel))} from the same round is saved under <b>{round.name}</b>. Choose that cycle to write them all as one set and get one file per year group back.
          </div>
        ) : null}
        {before && cycleId !== before.cycleId && d.cycleMap.has(before.cycleId) && (
          <div className="callout warn">
            This file was saved under {d.cycleMap.get(before.cycleId)!.name} before. Its reports move with it to {cycle?.name ?? 'the new cycle'}, and {d.cycleMap.get(before.cycleId)!.name} is removed if nothing else is left in it.
          </div>
        )}
      </div>

      {parsed.sheets.map((s, i) => {
        const c = choices[i];
        const g = c.groupId ? d.groupMap.get(c.groupId) : undefined;
        // Pupils another year group's file in the same cycle puts in this set stay in it.
        const ids = new Set([
          ...s.rows.map((r) => findPupil(r, d.pupils)?.id),
          ...others.flatMap((t) => t.sheets.filter((x) => x.groupId === c.groupId).flatMap((x) => x.rows.map((r) => r.pupilId))),
        ].filter(Boolean));
        const joining = g ? s.rows.filter((r) => { const p = findPupil(r, d.pupils); return !p || !g.pupilIds.includes(p.id); }).map(rowName) : [];
        const leaving = g ? g.pupilIds.filter((id) => !ids.has(id)).map((id) => d.pupilMap.get(id)).filter(Boolean).map((p) => `${p!.preferred || p!.forename} ${p!.surname}`) : [];
        const comment = s.fields.find((f) => f.role === 'comment');
        return (
          <div key={s.path} className="card stack">
            <div className="spread">
              <div>
                <h2>{s.group}</h2>
                <span className="muted small">Sheet “{s.name}” · {s.rows.length} pupils</span>
              </div>
              <span className="pill">{KIND_LABEL[c.kind]} report</span>
            </div>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
              <Field label="Save as the set">
                <select value={c.groupId} onChange={(e) => {
                  const x = d.groupMap.get(e.target.value);
                  setChoice(i, { groupId: e.target.value, name: x?.name ?? s.group, subject: x?.subject || c.subject });
                }}>
                  <option value="">A new set</option>
                  {d.groups.map((x) => <option key={x.id} value={x.id}>{x.name} ({KIND_LABEL[x.kind].toLowerCase()})</option>)}
                </select>
              </Field>
              {!c.groupId && <Field label="Name of the new set"><input type="text" value={c.name} onChange={(e) => setChoice(i, { name: e.target.value })} /></Field>}
              <Field label="Report type">
                <select value={c.kind} onChange={(e) => setChoice(i, { kind: e.target.value as Kind })}>
                  {(Object.keys(KIND_LABEL) as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                </select>
              </Field>
              {c.kind === 'subject' && <Field label="Subject"><input type="text" value={c.subject} onChange={(e) => setChoice(i, { subject: e.target.value })} placeholder="e.g. History" /></Field>}
            </div>
            <div className="small">
              {s.fields.map((f) => (
                <div key={f.col}><b style={{ fontWeight: 600 }}>{f.title}</b>: {describeField(f)}</div>
              ))}
              {comment && (comment.min || comment.max) ? (
                <div className="muted" style={{ marginTop: 4 }}>
                  {KIND_LABEL[c.kind]} reports in this cycle will be checked against {comment.min ? `${comment.min}–` : 'up to '}{comment.max} characters, and cannot be marked final outside it.
                </div>
              ) : null}
            </div>
            {g && (joining.length > 0 || leaving.length > 0) && (
              <div className={`callout ${leaving.length ? 'warn' : ''}`}>
                The set {g.name} will match this sheet.
                {joining.length > 0 && <> Joining: {joining.join(', ')}.</>}
                {leaving.length > 0 && <> Leaving the set (their past reports are kept): {leaving.join(', ')}.</>}
              </div>
            )}
            <div className="tablewrap" style={{ maxHeight: 260 }}>
              <table>
                <thead><tr><th>School ID</th><th>Pupil</th><th>In the app</th>{s.fields.map((f) => <th key={f.col}>{f.title} in the file</th>)}</tr></thead>
                <tbody>
                  {s.rows.map((r) => {
                    const p = findPupil(r, d.pupils);
                    return (
                      <tr key={r.row}>
                        <td className="small">{r.isamsId}</td>
                        <td>{r.forename}{r.preferred && r.preferred !== r.forename ? ` (${r.preferred})` : ''} {r.surname}</td>
                        <td>{p ? <span className="pill ok">Known</span> : <span className="pill">New</span>}</td>
                        {s.fields.map((f) => {
                          const v = r.values[f.col] ?? '';
                          return <td key={f.col} className="small muted">{v ? (v.length > 70 ? `${v.slice(0, 70)}…` : v) : '–'}</td>;
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}

      <div className="card stack">
        <h2>Pronouns</h2>
        {open.length ? (
          <>
            <p className="muted small">
              iSAMS gives no gender in this file. Choose once for the {open.length} pupil{open.length === 1 ? '' : 's'} whose pronouns are not already confirmed
              {people.length > open.length ? `; the other ${people.length - open.length} keep theirs` : ''}.
            </p>
            <div className="row">
              <Seg value={pronouns} onChange={setPronouns} options={[['guess', 'Guess from names'], ['m', 'All he/him'], ['f', 'All she/her']]} />
              <span className="muted small">
                {pronouns === 'guess'
                  ? `Guessing gives ${open.filter((p) => p.state === 'm').length} he/him, ${open.filter((p) => p.state === 'f').length} she/her${unclear.length ? `, and ${unclear.length} to choose later: ${unclear.map((p) => p.who).join(', ')}` : ''}.`
                  : `All ${open.length} will be ${pronouns === 'm' ? 'he/him' : 'she/her'}, marked as confirmed by you.`}
              </span>
            </div>
          </>
        ) : (
          <p className="muted small">Every pupil in this file already has confirmed pronouns, which are kept.</p>
        )}
      </div>

      {conflicts.length > 0 && (
        <div className="card stack">
          <div className="spread">
            <div>
              <h2>Where the file and the app differ</h2>
              <span className="muted small">{conflicts.length} to decide. Blank cells in the file never replace anything in the app.</span>
            </div>
            <span className="row">
              <button className="btn sm" onClick={() => setUseFile(new Set())}>Keep all the app’s</button>
              <button className="btn sm" onClick={() => setUseFile(new Set(conflicts.map((c) => c.id)))}>Take all the file’s</button>
            </span>
          </div>
          {conflicts.map((c) => {
            const file = useFile.has(c.id);
            const pick = (f: boolean) => setUseFile((s) => { const n = new Set(s); if (f) n.add(c.id); else n.delete(c.id); return n; });
            return (
              <div key={c.id} className="stack" style={{ gap: 6, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
                <b style={{ fontWeight: 600 }}>{c.who} <span className="muted small">· {c.field.title}</span></b>
                <div className="grid">
                  {([[false, 'In the app', c.app], [true, 'In the file', c.file]] as const).map(([f, label, text]) => (
                    <label key={label} className={`choice ${file === f ? 'on' : ''}`}>
                      <span className="row small"><input type="radio" name={c.id} checked={file === f} onChange={() => pick(f)} /> <b style={{ fontWeight: 600 }}>{label}</b> <span className="muted">{text.length} characters</span></span>
                      <p className="past">{text}</p>
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
          <p className="muted small">Text taken from the file is saved as a draft, so it goes through the checks before you mark it final.</p>
        </div>
      )}

      {error && <div className="callout error">{error}</div>}
      {problems.map((p) => <div key={p} className="callout warn">{p}</div>)}
      <div className="spread">
        <span className="muted small">Nothing is saved until you press the button. The file stays on this device.</span>
        <button className="btn primary" disabled={saving || problems.length > 0} onClick={save}>
          {saving ? 'Saving…' : `Save ${pupilsN} pupil${pupilsN === 1 ? '' : 's'} and start writing`}
        </button>
      </div>
    </div>
  );
}

/**
 * The iSAMS files for a cycle on the export screen. Where the cycle holds one file per year group,
 * the reports were written as one set, and each file is filled with its own pupils' reports.
 */
export function TemplateFiles({ cycle, templates }: { cycle: Cycle; templates: IsamsTemplate[] }) {
  const d = useData();
  const files = useMemo(() => cycleFiles(templates, cycle.id), [templates, cycle.id]);
  const several = files.length > 1;
  const plans = useMemo(() => files.map((t) => ({ t, plan: planExport(t, d.reports, d.pupilMap) })), [files, d.reports, d.pupilMap]);
  const withCells = plans.filter((x) => x.plan.fills.some((f) => f.cells.length));
  const [busy, setBusy] = useState(false);
  const downloadAll = async () => {
    setBusy(true);
    try {
      for (const [i, x] of withCells.entries()) {
        // A pause between files, so the browser takes each as its own download.
        if (i) await new Promise((r) => setTimeout(r, 600));
        await downloadFilled(x.t, x.plan, downloadName(x.t, several));
      }
      d.toast(`Saved ${withCells.length} file${withCells.length === 1 ? '' : 's'}; upload each to its own report cycle in iSAMS`);
    } catch (e) {
      d.toast(`Could not fill the templates: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="stack">
      {several && (
        <div className="card stack">
          <div className="spread">
            <div>
              <h2>{inWords(files.length).replace(/^./, (c) => c.toUpperCase())} iSAMS files, one per year group</h2>
              <span className="muted small">{files.map((t) => `${fileLabel(t)} (${t.sheets.reduce((n, s) => n + s.rows.length, 0)})`).join(' · ')}</span>
            </div>
            <button className="btn primary" disabled={!withCells.length || busy} onClick={downloadAll}>
              <Icon name="up" /> {withCells.length && withCells.length < files.length ? `Download the ${inWords(withCells.length)} with reports in` : `Download all ${inWords(files.length)} files`}
            </button>
          </div>
          <p className="muted small">
            You write {cycle.name} as one set; each file below takes only its own year group’s reports. Each file is named after its report cycle in iSAMS:
            upload it to that cycle. Your browser may ask once whether to allow several downloads.
          </p>
        </div>
      )}
      {files.map((t) => <TemplateCard key={t.id} t={t} several={several} />)}
    </div>
  );
}

/** One template on the export screen: who is ready, who is not, and the filled file. */
export function TemplateCard({ t, several = false }: { t: IsamsTemplate; several?: boolean }) {
  const d = useData();
  const plan = useMemo(() => planExport(t, d.reports, d.pupilMap), [t, d.reports, d.pupilMap]);
  const total = plan.sheets.reduce((n, s) => n + s.total, 0);
  const ready = plan.sheets.reduce((n, s) => n + s.ready, 0);
  const cells = plan.fills.reduce((n, f) => n + f.cells.length, 0);
  const shut = closing(t.info.end);
  const grades = t.sheets.some((s) => s.fields.some((f) => f.role === 'grade'));
  const name = downloadName(t, several);
  const download = async () => {
    try {
      await downloadFilled(t, plan, name);
      d.toast(`Saved ${name}; upload it to iSAMS`);
    } catch (e) {
      d.toast(`Could not fill the template: ${(e as Error).message}`);
    }
  };
  return (
    <div className="card stack">
      <div className="spread">
        <div>
          <h2>{several ? fileLabel(t) : t.info.cycleName || t.fileName}</h2>
          <span className="muted small">{[several && t.info.cycleName, t.fileName, t.info.downloaded && `downloaded ${stamp(t.info.downloaded)}`].filter(Boolean).join(' · ')}</span>
        </div>
        <span className="row">
          {shut.text && <span className={`pill ${shut.level}`}>{shut.text}</span>}
          <span className={`pill ${ready === total ? 'ok' : ''}`}>{ready} of {total} ready</span>
        </span>
      </div>
      {shut.level === 'error' && shut.text.startsWith('closed') && <div className="callout warn">The writing window for this cycle has closed in iSAMS, so it may refuse the upload. Ask your iSAMS administrator to reopen it if so.</div>}
      {plan.sheets.map((sp) => (
        <div key={sp.sheet.path} className="stack" style={{ gap: 6, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
          <div className="spread">
            <span><b style={{ fontWeight: 600 }}>{sp.sheet.group}</b> <span className="muted small">{KIND_LABEL[sp.sheet.kind]} · {sp.ready} of {sp.total} ready</span></span>
            <button className="btn ghost sm" onClick={() => d.go(`write?cycle=${t.cycleId}&group=${sp.sheet.groupId}`)}>Open in Write <Icon name="arrow" size={13} /></button>
          </div>
          <div className="bar"><i style={{ width: `${(sp.ready / Math.max(sp.total, 1)) * 100}%` }} /></div>
          {sp.problems.length > 0 && (
            <div className="callout error">{sp.problems.map((p, i) => <div key={i}><b>{p.who}</b>: {p.what}</div>)}</div>
          )}
          {sp.waiting.length > 0 && (
            <details>
              <summary className="small">Not ready yet ({new Set(sp.waiting.map((w) => w.who)).size}); their cells stay as they are in the file</summary>
              <ul className="small" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {sp.waiting.map((w, i) => <li key={i}>{w.who}: {w.what}</li>)}
              </ul>
            </details>
          )}
        </div>
      ))}
      {t.sent && (
        <p className={`small ${plan.changed ? '' : 'muted'}`}>
          Last downloaded {when(t.sent.at)}.{' '}
          {plan.changed ? <b>{plan.changed} cell{plan.changed === 1 ? ' has' : 's have'} changed since; download again and upload the new file.</b> : 'Nothing has changed since.'}
        </p>
      )}
      <div className="spread">
        <button className="btn ghost sm danger" onClick={async () => {
          if (confirm(`Forget the template file for ${t.info.cycleName || t.fileName}? Your reports stay; you would need to drop the template in again to export.`)) await db.templates.delete(t.id);
        }}><Icon name="trash" size={14} /> Forget template</button>
        <button className={`btn ${several ? '' : 'primary'}`} disabled={!cells} onClick={download}>
          <Icon name="up" /> {several ? `Download ${fileLabel(t)} file` : 'Download filled template'}
        </button>
      </div>
      <p className="muted small">
        The download is the file you got from iSAMS with only the comment{grades ? ' and grade' : ''} cells filled in; everything else is left exactly as iSAMS made it.
        Upload it in iSAMS where you downloaded the template. Only reports marked final go in{grades ? '; grades go in whenever chosen' : ''}.
      </p>
    </div>
  );
}
