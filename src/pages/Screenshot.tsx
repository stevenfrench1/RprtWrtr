import { useMemo, useState } from 'react';
import { importRoster } from '../lib/importer';
import type { Row } from '../lib/isams';
import { guessGender } from '../lib/names';
import { detectOrder, rowsToPupils, type NameOrder, type ReadPupil, type ReadRow } from '../lib/ocr';
import { KIND_LABEL, type Gender, type Kind } from '../types';
import { Field, Icon, Seg, useData } from '../ui';

/** Review what was read from a pasted class-list screenshot before it becomes pupils. */
export function ScreenshotReview(props: { url: string; rows: ReadRow[]; onDone: (msg: string) => void; onCancel: () => void }) {
  const d = useData();
  const [order, setOrder] = useState<NameOrder>(() => detectOrder(props.rows));
  const [pupils, setPupils] = useState<ReadPupil[]>(() => rowsToPupils(props.rows, detectOrder(props.rows)));
  const [setName, setSetName] = useState('');
  const [kind, setKind] = useState<Kind>('subject');
  const [subject, setSubject] = useState('');
  const [busy, setBusy] = useState(false);
  const edit = (i: number, patch: Partial<ReadPupil>) => setPupils(pupils.map((p, j) => (j === i ? { ...p, ...patch, unsure: false } : p)));
  const flagged = useMemo(() => pupils.filter((p) => !p.gender && guessGender(p.forename).basis !== 'assumed').length, [pupils]);
  const unsure = pupils.filter((p) => p.unsure).length;
  const existing = d.groups.find((g) => g.name.toLowerCase() === setName.trim().toLowerCase());
  const valid = pupils.filter((p) => p.forename.trim() && p.surname.trim());

  const run = async () => {
    setBusy(true);
    const rows: Row[] = valid.map((p) => ({
      isamsId: p.isamsId.trim(), forename: p.forename.trim(), preferred: '', surname: p.surname.trim(), gender: p.gender, genderByHand: p.byHand,
      year: '', form: '', house: '', set: '', subject: '', cycle: '', author: '', comment: '', grades: {},
    }));
    props.onDone(await importRoster(rows, { kind: existing?.kind ?? kind, defaultSet: setName.trim(), defaultSubject: subject.trim() }));
  };

  return (
    <div className="stack">
      <div className="card stack">
        <div className="spread">
          <div>
            <h2>Check what was read</h2>
            <span className="muted small">{pupils.length} pupils found. The screenshot was read on this device and has not been sent anywhere.</span>
          </div>
          <button className="btn ghost sm" onClick={props.onCancel}>Discard</button>
        </div>
        {!pupils.length && <div className="callout warn">No names could be picked out. Try a larger or sharper screenshot showing just the list, or add the pupils by hand below.</div>}
        {unsure > 0 && <div className="callout warn">{unsure} name{unsure === 1 ? ' was' : 's were'} hard to read and {unsure === 1 ? 'is' : 'are'} shaded. Compare {unsure === 1 ? 'it' : 'them'} with the screenshot.</div>}
        <div className="row">
          <span className="small" style={{ fontWeight: 500 }}>Names are written</span>
          <Seg value={order} onChange={(o) => { setOrder(o); setPupils(rowsToPupils(props.rows, o)); }}
            options={[['forenameFirst', 'Forename Surname'], ['surnameFirst', 'Surname Forename']]} />
          <span className="muted small">Only matters where the app cannot tell; lists with headings or "Surname, Forename" are read correctly either way.</span>
        </div>
        <div className="shot">
          <img src={props.url} alt="The pasted screenshot" />
          <div className="tablewrap">
            <table>
              <thead><tr><th>Forename</th><th>Surname</th><th>School ID</th><th>Pronouns</th><th /></tr></thead>
              <tbody>
                {pupils.map((p, i) => {
                  const g = guessGender(p.forename);
                  return (
                    <tr key={i} className={p.unsure ? 'unsure' : ''}>
                      <td><input type="text" value={p.forename} aria-label="Forename" onChange={(e) => edit(i, { forename: e.target.value })} /></td>
                      <td><input type="text" value={p.surname} aria-label="Surname" onChange={(e) => edit(i, { surname: e.target.value })} /></td>
                      <td style={{ width: 110 }}><input type="text" value={p.isamsId} aria-label="School ID" onChange={(e) => setPupils(pupils.map((x, j) => (j === i ? { ...x, isamsId: e.target.value } : x)))} /></td>
                      <td style={{ width: 170 }}>
                        <select value={p.gender} aria-label="Pronouns" style={{ width: '100%', borderColor: !p.gender && g.basis !== 'assumed' ? '#e2b560' : undefined }}
                          onChange={(e) => setPupils(pupils.map((x, j) => (j === i ? { ...x, gender: e.target.value as Gender | '', byHand: !!e.target.value } : x)))}>
                          <option value="">{g.basis === 'assumed' ? `${g.gender === 'm' ? 'he' : 'she'} (assumed)` : g.basis === 'ambiguous' ? 'Check: either-way name' : 'Check: name not known'}</option>
                          <option value="m">he</option><option value="f">she</option><option value="x">they</option>
                        </select>
                      </td>
                      <td><button className="btn ghost sm" aria-label="Remove row" onClick={() => setPupils(pupils.filter((_, j) => j !== i))}><Icon name="x" size={14} /></button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div style={{ padding: 8 }}>
              <button className="btn ghost sm" onClick={() => setPupils([...pupils, { forename: '', surname: '', isamsId: '', gender: '', unsure: false }])}><Icon name="plus" size={13} /> Add a row</button>
            </div>
          </div>
        </div>
      </div>

      <div className="card stack">
        <h2>Which set is this?</h2>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
          <Field label="Set name" hint="(type an existing name to add to it)">
            <input type="text" list="sets" value={setName} onChange={(e) => setSetName(e.target.value)} placeholder="e.g. 9H2" />
            <datalist id="sets">{d.groups.map((g) => <option key={g.id} value={g.name} />)}</datalist>
          </Field>
          {!existing && (
            <Field label="Report type">
              <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
                {(Object.keys(KIND_LABEL) as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </select>
            </Field>
          )}
          {!existing && kind === 'subject' && <Field label="Subject"><input type="text" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. History" /></Field>}
        </div>
        {flagged > 0 && <div className="callout">{flagged} pupil{flagged === 1 ? '' : 's'} will be flagged for you to choose pronouns, because the name is used either way or is not on the app's list. The rest are assumed from the name and marked so you can confirm them.</div>}
        {valid.some((p) => !p.isamsId.trim()) && <div className="callout warn">Some pupils have no School ID. They can be written about, but the upload file for iSAMS needs the ID; a later class-list import with IDs will fill them in by matching names.</div>}
        <div className="spread">
          <span className="muted small">Pupils already on file are matched by School ID, then by name, so pasting the same list twice does not duplicate anyone.</span>
          <button className="btn primary" disabled={busy || !valid.length || !setName.trim()} onClick={run}>Add {valid.length} pupil{valid.length === 1 ? '' : 's'}</button>
        </div>
      </div>
    </div>
  );
}
