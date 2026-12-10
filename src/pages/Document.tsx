import { useMemo, useState } from 'react';
import { db, newCycle, today } from '../db';
import { importReports } from '../lib/importer';
import { guessDate, type Row } from '../lib/isams';
import type { Line } from '../lib/docs';
import { segment } from '../lib/segment';
import { KIND_LABEL, type Kind } from '../types';
import { byName, Field, useData } from '../ui';

interface Item {
  on: boolean;
  /** A pupil id, '@new' to add the pupil named in the document, or '' for nobody yet. */
  pupil: string;
  name: string;
  forename: string;
  surname: string;
  kind: Kind | '';
  subject: string;
  author: string;
  text: string;
  grades: Record<string, string>;
  note: string;
}

/** Check how a Word or PDF document was split into reports before any are saved. */
export function DocumentReview(props: { name: string; lines: Line[]; onDone: (msg: string) => void; onCancel: () => void }) {
  const d = useData();
  const read = useMemo(() => segment(props.lines, d.pupils, props.name), []); // eslint-disable-line
  const [items, setItems] = useState<Item[]>(() =>
    read.segments.map((s) => ({
      on: !s.skip && (!!s.pupilId || !!s.name), pupil: s.pupilId || (s.name ? '@new' : ''), name: s.name, forename: s.forename, surname: s.surname,
      kind: s.kind, subject: s.subject, author: s.author, text: s.text, grades: s.grades, note: s.skip ? 'Left out unless you tick it' : s.unsure,
    })),
  );
  const match = d.cycles.find((c) => c.name.toLowerCase() === read.cycle.toLowerCase());
  const [cycleChoice, setCycleChoice] = useState(match?.id ?? (read.cycle ? '@new' : d.cycles.find((c) => !c.current)?.id ?? '@new'));
  const [newName, setNewName] = useState(read.cycle);
  const [tplId, setTplId] = useState('');
  const [kind, setKind] = useState<Kind>('subject');
  const [subject, setSubject] = useState('');
  const hasAuthors = items.some((i) => i.author);
  // Several teachers named in one document means it is not all mine.
  const mixed = new Set(items.map((i) => i.author).filter(Boolean)).size > 1;
  const [mine, setMine] = useState<'all' | 'none' | 'byName'>(!mixed ? 'all' : d.settings.voice.teacherName.trim() ? 'byName' : 'none');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pupils = useMemo(() => [...d.pupils].sort(byName), [d.pupils]);
  const edit = (i: number, patch: Partial<Item>) => setItems(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const kindOf = (i: Item) => i.kind || kind;
  const subjectOf = (i: Item) => (kindOf(i) === 'subject' ? i.subject || subject.trim() : '');
  const chosen = items.filter((i) => i.on && i.text.trim());
  const ready = chosen.filter((i) => i.pupil);
  const orphans = chosen.length - ready.length;
  const fresh = new Set(ready.filter((i) => i.pupil === '@new').map((i) => i.name)).size;
  const problems: string[] = [];
  if (cycleChoice === '@new' && !newName.trim()) problems.push('Name the report cycle these belong to.');
  if (ready.some((i) => kindOf(i) === 'subject' && !subjectOf(i))) problems.push('Some subject reports have no subject. Give one below, or type it on each report.');
  if (mine === 'byName' && !d.settings.voice.teacherName.trim()) problems.push('Set your name under My voice so your own reports can be recognised.');

  const run = async () => {
    setBusy(true);
    setError('');
    try {
      let cycleId = cycleChoice;
      if (cycleChoice === '@new') {
        const c = newCycle(newName.trim(), guessDate(newName, today()), !d.cycles.length, d.settings.templates.find((t) => t.id === tplId)?.limits);
        await db.cycles.add(c);
        cycleId = c.id;
      }
      // Two pieces for the same pupil and subject are one report in two parts.
      const byKind = new Map<Kind, Map<string, Row>>();
      for (const i of ready) {
        const p = d.pupilMap.get(i.pupil);
        const k = kindOf(i);
        const rows = byKind.get(k) ?? new Map<string, Row>();
        byKind.set(k, rows);
        const key = `${p?.id ?? i.name.toLowerCase()}|${subjectOf(i).toLowerCase()}`;
        const had = rows.get(key);
        if (had) {
          had.comment += '\n\n' + i.text.trim();
          Object.assign(had.grades, i.grades);
        } else
          rows.set(key, {
            isamsId: p?.isamsId ?? '', forename: p?.forename ?? i.forename, preferred: '', surname: p?.surname ?? i.surname, gender: '',
            year: '', form: '', house: '', set: '', subject: subjectOf(i), cycle: '', author: i.author, comment: i.text.trim(), grades: { ...i.grades },
          });
      }
      const msgs: string[] = [];
      for (const [k, rows] of byKind)
        msgs.push(`${KIND_LABEL[k]}: ${await importReports([...rows.values()], { kind: k, cycleId, defaultSubject: subject.trim(), mine, teacherName: d.settings.voice.teacherName })}`);
      props.onDone(msgs.join(' '));
    } catch (e) {
      setError(`Import failed: ${(e as Error).message}`);
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <div className="card stack">
        <div className="spread">
          <div>
            <h2>{props.name}</h2>
            <span className="muted small">{items.length} report{items.length === 1 ? '' : 's'} found. The document was read on this device and has not been sent anywhere.</span>
          </div>
          <button className="btn ghost sm" onClick={props.onCancel}>Skip this file</button>
        </div>
        {!items.length && <div className="callout warn">No reports could be picked out of this document. If it is a scan, or the reports sit inside pictures, there is no text to read.</div>}
        {!d.pupils.length && items.length > 0 && <div className="callout warn">There are no pupils on file yet, so names can only be guessed. Import your class lists first and this document will match far better.</div>}
        {items.some((i) => !i.pupil) && d.pupils.length > 0 && (
          <div className="callout warn">
            {items.filter((i) => !i.pupil).length} report{items.filter((i) => !i.pupil).length === 1 ? ' has' : 's have'} no pupil yet. Choose one on each, or{' '}
            <select aria-label="Give all unmatched reports to" value="" onChange={(e) => e.target.value && setItems(items.map((x) => (x.pupil ? x : { ...x, pupil: e.target.value, on: true })))}>
              <option value="">give them all to…</option>
              {pupils.map((p) => <option key={p.id} value={p.id}>{p.surname}, {p.preferred || p.forename}</option>)}
            </select>
          </div>
        )}
      </div>

      {items.length > 0 && (
        <div className="card stack">
          <h2>Details</h2>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
            <Field label="Report cycle">
              <select value={cycleChoice} onChange={(e) => setCycleChoice(e.target.value)}>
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
            {items.some((i) => !i.kind) && (
              <Field label="Report type" hint="(where the document does not say)">
                <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
                  {(Object.keys(KIND_LABEL) as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                </select>
              </Field>
            )}
            {items.some((i) => kindOf(i) === 'subject' && !i.subject) && (
              <Field label="Subject" hint="(where the document does not say)"><input type="text" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. History" /></Field>
            )}
            <Field label="Who wrote these?">
              <select value={mine} onChange={(e) => setMine(e.target.value as typeof mine)}>
                <option value="all">I wrote all of them</option>
                <option value="none">Colleagues wrote them</option>
                {hasAuthors && <option value="byName">Mixed; mine are the ones with my name</option>}
              </select>
            </Field>
          </div>
        </div>
      )}

      {items.map((it, i) => (
        <div key={i} className="card stack docseg" style={{ opacity: it.on ? 1 : 0.6 }}>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <label className="row small"><input type="checkbox" checked={it.on} onChange={(e) => edit(i, { on: e.target.checked })} /> Include</label>
            <select aria-label="Pupil" value={it.pupil} style={{ borderColor: it.pupil ? undefined : '#e2b560' }} onChange={(e) => edit(i, { pupil: e.target.value, on: !!e.target.value })}>
              <option value="">Choose the pupil…</option>
              {it.name && !read.segments[i].pupilId && <option value="@new">New pupil: {it.name}</option>}
              {pupils.map((p) => <option key={p.id} value={p.id}>{p.surname}, {p.preferred || p.forename}</option>)}
            </select>
            <select aria-label="Report type" value={kindOf(it)} onChange={(e) => edit(i, { kind: e.target.value as Kind })}>
              {(Object.keys(KIND_LABEL) as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
            </select>
            {kindOf(it) === 'subject' && <input type="text" aria-label="Subject" style={{ width: 160 }} value={it.subject} placeholder={subject || 'Subject'} onChange={(e) => edit(i, { subject: e.target.value })} />}
            {it.author && <span className="muted small">{it.author}</span>}
            {Object.keys(it.grades).length > 0 && <span className="muted small">{Object.entries(it.grades).map(([k, v]) => `${k} ${v}`).join(', ')}</span>}
            {it.note && <span className={`pill ${it.note.startsWith('Matched') ? '' : 'warn'}`}>{it.note}</span>}
          </div>
          <textarea className="serif" aria-label="Report text" rows={Math.min(9, Math.max(3, Math.ceil(it.text.length / 110)))} value={it.text} onChange={(e) => edit(i, { text: e.target.value })} />
        </div>
      ))}

      {items.length > 0 && (
        <div className="card stack">
          {problems.map((p) => <div key={p} className="callout warn">{p}</div>)}
          {error && <div className="callout error">{error}</div>}
          <div className="spread">
            <span className="muted small">
              {orphans > 0 && `${orphans} ticked report${orphans === 1 ? ' has' : 's have'} no pupil and will be left out. `}
              {fresh > 0 && `${fresh} new pupil${fresh === 1 ? '' : 's'} will be added. `}
              An import never overwrites text you have written here.
            </span>
            <button className="btn primary" disabled={busy || problems.length > 0 || !ready.length} onClick={run}>Import {ready.length} report{ready.length === 1 ? '' : 's'}</button>
          </div>
        </div>
      )}
    </div>
  );
}
