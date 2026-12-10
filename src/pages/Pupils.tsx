import { useState } from 'react';
import { db, uid } from '../db';
import { fullName, KIND_LABEL, type Kind, type Pupil } from '../types';
import { assumeIfUnset, pronounState } from '../lib/names';
import { targetOf } from '../lib/progress';
import { setSiblings, siblingsOf, suggestions, suggestionsFor } from '../lib/siblings';
import { byName, Commit, Dialog, Field, Icon, Seg, useData } from '../ui';
import { FollowedUp, GradeHistory, WithTarget } from './History';
import { AcademicPicture, GradePaste } from './Grades';
import { PronounControl, PronounReview } from './Pronouns';

export function PupilsPage() {
  const d = useData();
  const [tab, setTab] = useState<'pupils' | 'sets'>('pupils');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState('');
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = d.pupils
    .filter((p) => words.every((w) => `${fullName(p)} ${p.forename} ${p.form} ${p.house} ${p.year}`.toLowerCase().includes(w)))
    .sort(byName);
  const [reviewing, setReviewing] = useState(false);
  const [sibs, setSibs] = useState(false);
  const pairs = suggestions(d.pupils);
  const unset = d.pupils.filter((p) => pronounState(p) === 'unset').length;
  const assumed = d.pupils.filter((p) => pronounState(p) === 'assumed').length;
  const addPupil = async () => {
    const id = uid();
    await db.pupils.add({ id, isamsId: '', forename: '', preferred: '', surname: '', gender: 'x', year: '', form: '', house: '' });
    setOpen(id);
  };

  return (
    <div className="page">
      <header>
        <div className="spread">
          <h1>Pupils and sets</h1>
          <div className="row">
            <button className="btn" onClick={() => d.go('import')}><Icon name="down" /> Import from iSAMS</button>
            {tab === 'pupils' ? (
              <button className="btn" onClick={addPupil}><Icon name="plus" /> Add pupil</button>
            ) : (
              <button className="btn" onClick={() => db.groups.add({ id: uid(), name: 'New set', kind: 'subject', subject: '', pupilIds: [] })}><Icon name="plus" /> New set</button>
            )}
          </div>
        </div>
      </header>
      <div className="row" style={{ marginBottom: 14 }}>
        <Seg value={tab} onChange={setTab} options={[['pupils', `Pupils ${d.pupils.length}`], ['sets', `Sets ${d.groups.length}`]]} />
        {tab === 'pupils' && <input type="search" className="grow" placeholder="Search by name, form or house" value={q} onChange={(e) => setQ(e.target.value)} />}
      </div>

      {tab === 'pupils' && unset + assumed > 0 && (
        <div className={`callout ${unset ? 'warn' : ''} spread`} style={{ marginBottom: 14 }}>
          <span>
            {unset > 0 && <><b>{unset} pupil{unset === 1 ? ' needs' : 's need'} pronouns choosing</b> (the name is used either way, or is not one the app knows). </>}
            {assumed > 0 && <>{assumed} {assumed === 1 ? 'has' : 'have'} pronouns assumed from the name, waiting for you to confirm.</>}
          </span>
          <button className="btn sm" onClick={() => setReviewing(true)}>Check pronouns</button>
        </div>
      )}

      {tab === 'pupils' && pairs.length > 0 && (
        <div className="callout warn spread" style={{ marginBottom: 14 }}>
          <span>
            <b>{pairs.length} possible sibling pair{pairs.length === 1 ? '' : 's'} to confirm</b> (pupils sharing a surname).
            Siblings' reports are drafted to differ in syntax, style, structure and focus, and checked against each other.
          </span>
          <button className="btn sm" onClick={() => setSibs(true)}>Check siblings</button>
        </div>
      )}

      {tab === 'pupils' &&
        (list.length ? (
          <div className="tablewrap">
            <table>
              <thead><tr><th>Name</th><th>Year</th><th>Form</th><th>House</th><th>Pronouns</th><th>Sets</th><th>Reports</th><th>Notes</th></tr></thead>
              <tbody>
                {list.map((p) => (
                  <tr key={p.id} className="click" onClick={() => setOpen(p.id)}>
                    <td>
                      <b style={{ fontWeight: 600 }}>{p.surname}</b>, {p.forename}{p.preferred && p.preferred !== p.forename ? ` (${p.preferred})` : ''}
                      {siblingsOf(p, d.pupils).length > 0 && <span className="pill" style={{ marginLeft: 6 }} title={`Sibling of ${siblingsOf(p, d.pupils).map(fullName).join(', ')}`}>sibling</span>}
                    </td>
                    <td>{p.year}</td><td>{p.form}</td><td>{p.house}</td>
                    <td onClick={(e) => e.stopPropagation()}><PronounControl pupil={p} /></td>
                    <td className="muted small">{d.groups.filter((g) => g.pupilIds.includes(p.id)).map((g) => g.name).join(', ')}</td>
                    <td>{d.reports.filter((r) => r.pupilId === p.id && r.text.trim()).length}</td>
                    <td>{d.notes.filter((n) => n.pupilId === p.id).length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty card"><h2>No pupils{q ? ' match' : ' yet'}</h2><p>Import a class list from iSAMS, or add pupils by hand.</p></div>
        ))}

      {tab === 'sets' &&
        (d.groups.length ? (
          <div className="tablewrap">
            <table>
              <thead><tr><th>Set</th><th>Report type</th><th>Subject</th><th>Pupils</th><th /></tr></thead>
              <tbody>
                {d.groups.map((g) => (
                  <tr key={g.id}>
                    <td><Commit value={g.name} onCommit={(v) => db.groups.update(g.id, { name: v })} /></td>
                    <td>
                      <select value={g.kind} onChange={(e) => db.groups.update(g.id, { kind: e.target.value as Kind })}>
                        {(Object.keys(KIND_LABEL) as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                      </select>
                    </td>
                    <td>{g.kind === 'subject' ? <Commit value={g.subject} placeholder="e.g. History" onCommit={(v) => db.groups.update(g.id, { subject: v })} /> : <span className="muted">n/a</span>}</td>
                    <td>{g.pupilIds.filter((id) => d.pupilMap.has(id)).length}</td>
                    <td>
                      <button className="btn ghost sm danger" onClick={() => confirm(`Delete the set "${g.name}"? Pupils and their reports are kept.`) && db.groups.delete(g.id)}>
                        <Icon name="trash" size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty card"><h2>No sets yet</h2><p>Sets are created automatically when you import a class list with a set column.</p></div>
        ))}

      {reviewing && <PronounReview onClose={() => setReviewing(false)} />}
      {sibs && <SiblingReview onClose={() => setSibs(false)} />}
      {open && d.pupilMap.get(open) && <Profile pupil={d.pupilMap.get(open)!} onClose={() => setOpen('')} />}
    </div>
  );
}

const where = (p: Pupil) => [p.year && (/^\d+$/.test(p.year.trim()) ? `Year ${p.year.trim()}` : p.year), p.form, p.house].filter(Boolean).join(', ');

/** Pupils who share a surname, one pair at a time: the teacher says whether they are siblings. */
function SiblingReview({ onClose }: { onClose: () => void }) {
  const d = useData();
  const pairs = suggestions(d.pupils);
  const confirmed = d.pupils.filter((p) => siblingsOf(p, d.pupils).length).length;
  return (
    <Dialog title="Possible siblings" narrow onClose={onClose} footer={<><span className="muted small">{confirmed ? `${confirmed} pupils have a confirmed sibling` : ''}</span><button className="btn primary" onClick={onClose}>Done</button></>}>
      <p className="muted small">
        Pupils who share a surname. Confirm the real brothers and sisters: their reports this cycle, of every kind, are drafted in different shapes and checked so no two read alike.
      </p>
      {pairs.length ? (
        <div className="stack" style={{ gap: 8 }}>
          {pairs.map(([a, b]) => (
            <div key={`${a.id}-${b.id}`} className="spread" style={{ borderBottom: '1px solid #efece6', paddingBottom: 8 }}>
              <span>
                <b style={{ fontWeight: 600 }}>{fullName(a)}</b> <span className="muted small">{where(a)}</span>
                <br />
                <b style={{ fontWeight: 600 }}>{fullName(b)}</b> <span className="muted small">{where(b)}</span>
              </span>
              <span className="row" style={{ flexWrap: 'nowrap' }}>
                <button className="btn sm" onClick={() => setSiblings(a, b, true)}>Siblings</button>
                <button className="btn ghost sm" onClick={() => setSiblings(a, b, false)}>Not siblings</button>
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="callout ok">All done: every shared surname has been confirmed or ruled out.</div>
      )}
    </Dialog>
  );
}

/** Confirmed siblings on a pupil's record, with any unconfirmed suggestions and a way to link one by hand. */
function Siblings({ pupil: p }: { pupil: Pupil }) {
  const d = useData();
  const [adding, setAdding] = useState('');
  const sibs = siblingsOf(p, d.pupils);
  const maybe = suggestionsFor(p, d.pupils);
  const others = d.pupils.filter((q) => q.id !== p.id && !sibs.includes(q)).sort(byName);
  return (
    <div>
      <h3 style={{ marginBottom: 6 }}>Siblings</h3>
      <div className="row">
        {sibs.map((q) => (
          <span key={q.id} className="pill ok">
            {fullName(q)}
            <button className="linkish" title="Not siblings" aria-label={`${fullName(q)} is not a sibling`} onClick={() => setSiblings(p, q, false)}>×</button>
          </span>
        ))}
        {maybe.map((q) => (
          <span key={q.id} className="pill warn">
            {fullName(q)}?
            <button className="linkish" onClick={() => setSiblings(p, q, true)}>Yes</button>
            <button className="linkish" onClick={() => setSiblings(p, q, false)}>No</button>
          </span>
        ))}
        {!sibs.length && !maybe.length && <span className="muted small">None recorded.</span>}
        <select aria-label="Add a sibling" value={adding} style={{ maxWidth: 220 }}
          onChange={async (e) => { const q = d.pupilMap.get(e.target.value); if (q) await setSiblings(p, q, true); setAdding(''); }}>
          <option value="">Add a sibling…</option>
          {others.map((q) => <option key={q.id} value={q.id}>{fullName(q)}</option>)}
        </select>
      </div>
    </div>
  );
}

function Profile({ pupil: p, onClose }: { pupil: Pupil; onClose: () => void }) {
  const d = useData();
  const [pasting, setPasting] = useState(false);
  const set = (patch: Partial<Pupil>) => {
    // A newly typed forename gets the same name-based assumption as an import would give it.
    const next = { ...p, ...patch };
    if (patch.forename !== undefined && assumeIfUnset(next)) Object.assign(patch, { gender: next.gender, genderSrc: next.genderSrc });
    return db.pupils.update(p.id, patch);
  };
  const reports = d.reports
    .filter((r) => r.pupilId === p.id && r.text.trim())
    .sort((a, b) => (d.cycleMap.get(b.cycleId)?.date ?? '').localeCompare(d.cycleMap.get(a.cycleId)?.date ?? ''));
  const notes = d.notes.filter((n) => n.pupilId === p.id).sort((a, b) => b.date.localeCompare(a.date));
  const remove = async () => {
    if (!confirm(`Delete ${fullName(p)} with all their reports and notes? This cannot be undone.`)) return;
    await db.reports.bulkDelete(d.reports.filter((r) => r.pupilId === p.id).map((r) => r.id));
    await db.notes.bulkDelete(notes.map((n) => n.id));
    for (const g of d.groups) if (g.pupilIds.includes(p.id)) await db.groups.update(g.id, { pupilIds: g.pupilIds.filter((x) => x !== p.id) });
    await db.pupils.delete(p.id);
    onClose();
  };
  return (
    <Dialog title={fullName(p).trim() || 'New pupil'} onClose={onClose}
      footer={<><button className="btn ghost danger" onClick={remove}>Delete pupil</button><button className="btn primary" onClick={onClose}>Done</button></>}>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
        <Field label="Forename"><Commit value={p.forename} onCommit={(v) => set({ forename: v })} /></Field>
        <Field label="Known as"><Commit value={p.preferred} placeholder={p.forename} onCommit={(v) => set({ preferred: v })} /></Field>
        <Field label="Surname"><Commit value={p.surname} onCommit={(v) => set({ surname: v })} /></Field>
        <Field label="School ID"><Commit value={p.isamsId} onCommit={(v) => set({ isamsId: v })} /></Field>
        <div className="field" style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, fontWeight: 500 }}>Pronouns<PronounControl pupil={p} /></div>
        <Field label="Year"><Commit value={p.year} onCommit={(v) => set({ year: v })} /></Field>
        <Field label="Form"><Commit value={p.form} onCommit={(v) => set({ form: v })} /></Field>
        <Field label="House"><Commit value={p.house} onCommit={(v) => set({ house: v })} /></Field>
      </div>
      <div>
        <h3 style={{ marginBottom: 6 }}>Sets</h3>
        <div className="row">
          {d.groups.map((g) => {
            const on = g.pupilIds.includes(p.id);
            return (
              <label key={g.id} className="check">
                <input type="checkbox" checked={on} onChange={() => db.groups.update(g.id, { pupilIds: on ? g.pupilIds.filter((x) => x !== p.id) : [...g.pupilIds, p.id] })} />
                {g.name}
              </label>
            );
          })}
          {!d.groups.length && <span className="muted small">No sets yet.</span>}
        </div>
      </div>
      <Siblings pupil={p} />
      {d.current && <AcademicPicture pupil={p} cycle={d.current} onPaste={() => setPasting(true)} open />}
      {pasting && d.current && <GradePaste pupil={p} cycle={d.current} onClose={() => setPasting(false)} />}
      <div>
        <div className="spread"><h3>Notes</h3><button className="btn sm" onClick={() => d.quickNote(p.id)}><Icon name="plus" size={13} /> Note</button></div>
        {notes.length ? <ul style={{ margin: '6px 0', paddingLeft: 18 }}>{notes.map((n) => <li key={n.id}><span className="muted small">{n.date} </span>{n.text}</li>)}</ul> : <p className="muted small">None yet.</p>}
      </div>
      {reports.some((r) => Object.values(r.grades).some(Boolean)) && (
        <div className="stack" style={{ gap: 6 }}>
          <h3>Grades over time</h3>
          <GradeHistory pupilId={p.id} />
        </div>
      )}
      <div className="stack">
        <h3>Report history</h3>
        {reports.length ? reports.map((r) => (
          <div key={r.id}>
            <div className="past-h">
              <b>{d.cycleMap.get(r.cycleId)?.name} · {r.subject || KIND_LABEL[r.kind]}{!r.mine && r.author ? ` · ${r.author}` : ''}</b>
              <span className="muted">{Object.entries(r.grades).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(' · ')}</span>
            </div>
            <p className="past"><WithTarget text={r.text} target={targetOf(r)} /></p>
            <FollowedUp d={d} report={r} />
          </div>
        )) : <p className="muted small">No reports on record. Import past reports from iSAMS to build the history.</p>}
      </div>
    </Dialog>
  );
}
