import { useMemo, useState } from 'react';
import { db, importedCycle } from '../db';
import { importNotes, importReports } from '../lib/importer';
import { guessDate, type Row } from '../lib/isams';
import type { Line } from '../lib/docs';
import { saveSamples } from '../lib/learn';
import { fromFileName, readNotes } from '../lib/samples';
import { looksLikeNotes, segment } from '../lib/segment';
import { cycleLabel, KIND_LABEL, type Kind, type Pupil } from '../types';
import { byName, Field, useData } from '../ui';

interface Item {
  on: boolean;
  /** A pupil id, '@new' to add the pupil named in the document, or '' for nobody yet. */
  pupil: string;
  forename: string;
  surname: string;
  preferred: string;
  kind: Kind | '';
  subject: string;
  author: string;
  text: string;
  grades: Record<string, string>;
  note: string;
}

const nameOf = (i: Pick<Item, 'forename' | 'surname'>) => `${i.forename} ${i.surname}`.trim();
const listName = (p: Pupil) => (p.surname ? `${p.surname}, ${p.preferred || p.forename}` : `${p.preferred || p.forename} (first name only)`);

/** Check how a Word or PDF document was split into reports (or notes) before any are saved. */
export function DocumentReview(props: { name: string; lines: Line[]; onDone: (msg: string) => void; onCancel: () => void }) {
  const d = useData();
  const read = useMemo(() => segment(props.lines, d.pupils, props.name, d.groups), []); // eslint-disable-line
  const [items, setItems] = useState<Item[]>(() =>
    read.segments.map((s) => ({
      on: !s.skip && (!!s.pupilId || !!s.name), pupil: s.pupilId || (s.name ? '@new' : ''), forename: s.forename, surname: s.surname,
      preferred: s.preferred, kind: s.kind, subject: s.subject, author: s.author, text: s.text, grades: s.grades,
      note: s.skip ? 'Left out unless you tick it' : s.unsure,
    })),
  );
  const [as, setAs] = useState<'reports' | 'notes'>(looksLikeNotes(props.name) ? 'notes' : 'reports');
  const notes = as === 'notes';
  const match = d.cycles.find((c) => c.name.toLowerCase() === read.cycle.toLowerCase());
  // Reports dropped in are usually old ones; notes are usually for the cycle being written, and only notes filed
  // under it go into its drafts.
  const cycleFor = (a: typeof as) =>
    match?.id ?? (a === 'notes' && d.current ? d.current.id : read.cycle ? '@new' : d.cycles.find((c) => !c.current)?.id ?? '@new');
  const [cycleChoice, setCycleChoice] = useState(() => cycleFor(as));
  const [cyclePicked, setCyclePicked] = useState(false);
  const [newName, setNewName] = useState(read.cycle);
  const [tplId, setTplId] = useState('');
  // "Fifth Form house notes": the file name may say whose report these are for.
  const [kind, setKind] = useState<Kind>(() => fromFileName(props.name).kind || 'subject');
  // Where the text does not settle the subject, the one most of my reports are in is the likeliest.
  const usual = useMemo(() => {
    const subs = d.reports.filter((r) => r.mine && r.kind === 'subject' && r.subject).map((r) => r.subject);
    const top = [...new Set(subs)].map((x) => [x, subs.filter((y) => y === x).length] as const).sort((a, b) => b[1] - a[1])[0];
    return top && top[1] >= subs.length * 0.8 ? top[0] : '';
  }, []); // eslint-disable-line
  const [subject, setSubject] = useState(read.subject || usual);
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
  const ready = chosen.filter((i) => i.pupil && (i.pupil !== '@new' || i.forename.trim()));
  const orphans = chosen.length - ready.length;
  const fresh = new Set(ready.filter((i) => i.pupil === '@new').map((i) => nameOf(i).toLowerCase())).size;
  const firstOnly = ready.filter((i) => i.pupil === '@new' && !i.surname.trim()).length;
  const problems: string[] = [];
  if (cycleChoice === '@new' && !newName.trim()) problems.push(`Name the report cycle ${notes ? 'these notes were written for' : 'these belong to'}.`);
  if (!notes && ready.some((i) => kindOf(i) === 'subject' && !subjectOf(i))) problems.push('Some subject reports have no subject. Give one below, or type it on each report.');
  if (!notes && mine === 'byName' && !d.settings.voice.teacherName.trim()) problems.push('Set your name under My voice so your own reports can be recognised.');
  const what = notes ? 'note' : 'report';

  const run = async () => {
    setBusy(true);
    setError('');
    try {
      let cycleId = cycleChoice;
      if (cycleChoice === '@new') {
        const c = importedCycle(newName.trim(), !d.cycles.length, d.settings.templates.find((t) => t.id === tplId)?.limits);
        await db.cycles.add(c);
        cycleId = c.id;
      }
      const cycleDate = d.cycleMap.get(cycleId)?.date ?? guessDate(newName.trim(), new Date().toISOString().slice(0, 10));
      const rowOf = (i: Item): Row => {
        const p = d.pupilMap.get(i.pupil);
        return {
          pupilId: p?.id, isamsId: p?.isamsId ?? '', forename: p?.forename || i.forename.trim(), surname: p?.surname || i.surname.trim(),
          preferred: p ? '' : i.preferred.trim(), gender: '', year: '', form: '', house: '', set: '', subject: subjectOf(i), cycle: '',
          author: i.author, comment: i.text.trim(), grades: { ...i.grades },
        };
      };
      const keyOf = (i: Item) => (d.pupilMap.has(i.pupil) ? i.pupil : nameOf(i).toLowerCase());
      const msgs: string[] = [];
      if (notes) {
        // Notes are filed under the subject, or Tutor or House, as quick notes are.
        const byContext = new Map<string, Row[]>();
        for (const i of ready) {
          const k = kindOf(i);
          const context = k === 'subject' ? subjectOf(i) : k === 'tutor' ? 'Tutor' : 'House';
          byContext.set(context, [...(byContext.get(context) ?? []), rowOf(i)]);
        }
        for (const [context, rows] of byContext) msgs.push(await importNotes(rows, { date: cycleDate, context }));
      } else {
        // Two pieces for the same pupil and subject are one report in two parts.
        const byKind = new Map<Kind, Map<string, Row>>();
        for (const i of ready) {
          const k = kindOf(i);
          const rows = byKind.get(k) ?? new Map<string, Row>();
          byKind.set(k, rows);
          const key = `${keyOf(i)}|${subjectOf(i).toLowerCase()}`;
          const had = rows.get(key);
          if (had) {
            had.comment += '\n\n' + i.text.trim();
            Object.assign(had.grades, i.grades);
          } else rows.set(key, rowOf(i));
        }
        for (const [k, rows] of byKind)
          msgs.push(`${KIND_LABEL[k]}: ${await importReports([...rows.values()], { kind: k, cycleId, defaultSubject: subject.trim(), mine, teacherName: d.settings.voice.teacherName })}`);
      }
      props.onDone(msgs.join(' '));
    } catch (e) {
      setError(`Import failed: ${(e as Error).message}`);
      setBusy(false);
    }
  };

  // Notes from an earlier year, kept as they were before: beside the reports written from them, to learn from.
  const keepInVoice = async () => {
    setBusy(true);
    setError('');
    try {
      const drafts = readNotes(props.lines, props.name);
      if (!drafts.length) throw new Error('no notes on named pupils were found');
      const [f] = await saveSamples([{ source: drafts[0].source, drafts }]);
      props.onDone(`notes on ${f.added} pupil${f.added === 1 ? '' : 's'} kept in My voice${f.had ? ` (${f.had} already there)` : ''}, beside the reports written from them. They are not used as this term's notes.`);
    } catch (e) {
      setError(`Could not keep these in My voice: ${(e as Error).message}.`);
      setBusy(false);
    }
  };
  const elsewhere = notes && d.current && cycleChoice !== d.current.id;

  return (
    <div className="stack">
      <div className="card stack">
        <div className="spread">
          <div>
            <h2>{props.name}</h2>
            <span className="muted small">{items.length} {what}{items.length === 1 ? '' : 's'} found. The document was read on this device and has not been sent anywhere.</span>
          </div>
          <button className="btn ghost sm" onClick={props.onCancel}>Skip this file</button>
        </div>
        {!items.length && <div className="callout warn">Nothing could be picked out of this document. If it is a scan, or the reports sit inside pictures, there is no text to read.</div>}
        {!d.pupils.length && items.length > 0 && <div className="callout warn">There are no pupils on file yet, so names can only be guessed. Import your class lists first and this document will match far better.</div>}
        {items.some((i) => !i.pupil) && d.pupils.length > 0 && (
          <div className="callout warn">
            {items.filter((i) => !i.pupil).length} {what}{items.filter((i) => !i.pupil).length === 1 ? ' has' : 's have'} no pupil yet. Choose one on each, or{' '}
            <select aria-label="Give all unmatched items to" value="" onChange={(e) => e.target.value && setItems(items.map((x) => (x.pupil ? x : { ...x, pupil: e.target.value, on: true })))}>
              <option value="">give them all to…</option>
              {pupils.map((p) => <option key={p.id} value={p.id}>{listName(p)}</option>)}
            </select>
          </div>
        )}
        {firstOnly > 0 && (
          <div className="callout warn">
            {firstOnly} {what}{firstOnly === 1 ? ' gives' : 's give'} only a first name that is not on file. Type the surname on each if you know it. Otherwise
            {firstOnly === 1 ? ' that pupil is' : ' those pupils are'} added under the first name alone and never merged with anyone else, so it is better to import the class list first.
          </div>
        )}
      </div>

      {items.length > 0 && (
        <div className="card stack">
          <h2>Details</h2>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
            <Field label="These are" hint={notes ? '(filed on each pupil, and used in drafts for the cycle they are written for)' : undefined}>
              <select value={as} onChange={(e) => { const a = e.target.value as typeof as; setAs(a); if (!cyclePicked) setCycleChoice(cycleFor(a)); }}>
                <option value="reports">Reports</option>
                <option value="notes">My notes on each pupil</option>
              </select>
            </Field>
            <Field label={notes ? 'Written for the cycle' : 'Report cycle'}>
              <select value={cycleChoice} onChange={(e) => { setCycleChoice(e.target.value); setCyclePicked(true); }}>
                {d.cycles.map((c) => <option key={c.id} value={c.id}>{cycleLabel(c)}</option>)}
                <option value="@new">A new cycle…</option>
              </select>
            </Field>
            {cycleChoice === '@new' && <Field label="Cycle name"><input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Summer 2026" /></Field>}
            {cycleChoice === '@new' && !notes && d.settings.templates.length > 0 && (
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
              <Field label="Subject" hint={read.subject && subject === read.subject ? '(guessed from the text)' : usual && subject === usual ? '(the subject of your other reports)' : '(where the document does not say)'}>
                <input type="text" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. History" />
              </Field>
            )}
            {!notes && (
              <Field label="Who wrote these?">
                <select value={mine} onChange={(e) => setMine(e.target.value as typeof mine)}>
                  <option value="all">I wrote all of them</option>
                  <option value="none">Colleagues wrote them</option>
                  {hasAuthors && <option value="byName">Mixed; mine are the ones with my name</option>}
                </select>
              </Field>
            )}
          </div>
          {elsewhere && (
            <div className="callout warn">
              Only notes filed under {d.current!.name} go into its drafts. Filed under {cycleChoice === '@new' ? 'a new cycle' : d.cycleMap.get(cycleChoice)?.name}, these will not.
            </div>
          )}
        </div>
      )}

      {items.map((it, i) => (
        <div key={i} className="card stack docseg" style={{ opacity: it.on ? 1 : 0.6 }}>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <label className="row small"><input type="checkbox" checked={it.on} onChange={(e) => edit(i, { on: e.target.checked })} /> Include</label>
            <select aria-label="Pupil" value={it.pupil} style={{ borderColor: it.pupil ? undefined : '#e2b560' }} onChange={(e) => edit(i, { pupil: e.target.value, on: !!e.target.value })}>
              <option value="">Choose the pupil…</option>
              {it.forename && <option value="@new">New pupil{it.pupil === '@new' ? '' : `: ${nameOf(it)}`}</option>}
              {pupils.map((p) => <option key={p.id} value={p.id}>{listName(p)}</option>)}
            </select>
            {it.pupil === '@new' && (
              <>
                <input type="text" aria-label="Forename" style={{ width: 120 }} value={it.forename} placeholder="Forename" onChange={(e) => edit(i, { forename: e.target.value })} />
                <input type="text" aria-label="Surname" style={{ width: 130, borderColor: it.surname.trim() ? undefined : '#e2b560' }} value={it.surname} placeholder="Surname" onChange={(e) => edit(i, { surname: e.target.value })} />
                <input type="text" aria-label="Known as" style={{ width: 110 }} value={it.preferred} placeholder="Known as" onChange={(e) => edit(i, { preferred: e.target.value })} />
              </>
            )}
            <select aria-label="Report type" value={kindOf(it)} onChange={(e) => edit(i, { kind: e.target.value as Kind })}>
              {(Object.keys(KIND_LABEL) as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
            </select>
            {kindOf(it) === 'subject' && <input type="text" aria-label="Subject" style={{ width: 140 }} value={it.subject} placeholder={subject || 'Subject'} onChange={(e) => edit(i, { subject: e.target.value })} />}
            {it.author && <span className="muted small">{it.author}</span>}
            {Object.keys(it.grades).length > 0 && <span className="muted small">{Object.entries(it.grades).map(([k, v]) => `${k} ${v}`).join(', ')}</span>}
            {it.note && <span className={`pill ${it.note.startsWith('Matched') ? '' : 'warn'}`}>{it.note}</span>}
          </div>
          <textarea className="serif" aria-label={notes ? 'Note text' : 'Report text'} rows={Math.min(9, Math.max(3, Math.ceil(it.text.length / 110)))} value={it.text} onChange={(e) => edit(i, { text: e.target.value })} />
        </div>
      ))}

      {items.length > 0 && (
        <div className="card stack">
          {problems.map((p) => <div key={p} className="callout warn">{p}</div>)}
          {error && <div className="callout error">{error}</div>}
          <div className="spread">
            <span className="muted small">
              {orphans > 0 && `${orphans} ticked ${what}${orphans === 1 ? ' has' : 's have'} no pupil and will be left out. `}
              {fresh > 0 && `${fresh} new pupil${fresh === 1 ? '' : 's'} will be added. `}
              {notes ? 'A note already on file is not added twice.' : 'An import never overwrites text you have written here.'}
            </span>
            <div className="row">
              {notes && <button className="btn ghost" disabled={busy} onClick={keepInVoice} title="For notes from an earlier year: kept beside the reports written from them, not filed on pupils">Old notes: keep in My voice</button>}
              <button className="btn primary" disabled={busy || problems.length > 0 || !ready.length} onClick={run}>Import {ready.length} {what}{ready.length === 1 ? '' : 's'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
