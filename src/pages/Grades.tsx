import { useMemo, useState } from 'react';
import { db } from '../db';
import { sheetFor } from '../lib/brief';
import { analyse, list, namesIn, parseGradeSheet, type Analysis, type Headline, type SheetRow } from '../lib/grades';
import { clearGradeSheet, saveGradeSheet } from '../lib/importer';
import { fullName, knownAs, type Cycle, type Pupil, type Report } from '../types';
import { Dialog, Icon, useData } from '../ui';

const TONE: Record<Headline['tone'], [string, string]> = { strength: ['ok', 'Strength'], support: ['warn', 'Support'] };

/**
 * A pupil's grades across every subject this cycle, with the one or two headlines that should
 * shape the academic comments. With a report, the headlines can be ticked in or out of the draft.
 */
export function AcademicPicture(props: { pupil: Pupil; cycle: Cycle; report?: Report; onPaste: () => void; open?: boolean }) {
  const d = useData();
  const { pupil: p, cycle, report } = props;
  const rows = useMemo(() => sheetFor(d, p.id, cycle.id), [d.reports, p.id, cycle.id]); // eslint-disable-line
  const a = useMemo(() => analyse(rows), [rows]);
  const on = report?.focus ?? a.picked;
  const toggle = (id: string) => report && db.reports.update(report.id, { focus: on.includes(id) ? on.filter((x) => x !== id) : [...on, id] });
  const shown = a.headlines.filter((h) => on.includes(h.id));
  const more = a.headlines.filter((h) => !on.includes(h.id));
  const item = (h: Headline) => (
    <li key={h.id} className={on.includes(h.id) ? 'on' : ''}>
      {report ? (
        <label className="check">
          <input type="checkbox" checked={on.includes(h.id)} onChange={() => toggle(h.id)} />
          <HeadlineText h={h} />
        </label>
      ) : (
        <HeadlineText h={h} />
      )}
    </li>
  );

  return (
    <section className="acad">
      <div className="spread">
        <h3>Academic picture</h3>
        <span className="row" style={{ gap: 4 }}>
          {rows.length > 0 && <span className="muted small">{rows.length} subjects · 1 best, 5 weakest</span>}
          <button className="btn ghost sm" onClick={props.onPaste}>
            <Icon name="down" size={13} /> {rows.length ? 'Replace' : 'Paste grades from iSAMS'}
          </button>
        </span>
      </div>
      {!rows.length ? (
        <p className="muted small">
          Paste {knownAs(p)}'s grade summary from iSAMS (preparation, participation, behaviour and attainment in each subject).
          The app picks out the strongest subjects and where support is needed, to shape the academic comments.
        </p>
      ) : (
        <>
          {a.headlines.length > 0 ? (
            <>
              {shown.length > 0 && <ul className="heads">{shown.map(item)}</ul>}
              {more.length > 0 && (
                <details>
                  <summary className="small">{report ? 'Other headlines to choose from' : 'Other things that stand out'} ({more.length})</summary>
                  <ul className="heads">{more.map(item)}</ul>
                </details>
              )}
            </>
          ) : (
            <p className="small">{a.note}</p>
          )}
          {report && a.headlines.length > 0 && (
            <p className="muted small">
              {on.filter((id) => a.headlines.some((h) => h.id === id)).length
                ? 'Ticked headlines go into the draft as the points the academic comments rest on. One or two work best.'
                : 'Nothing ticked: the draft gets the grades but no headlines.'}
              {report.focus && (
                <> <button className="linkish" onClick={() => db.reports.update(report.id, { focus: undefined })}>Back to the app's pick</button></>
              )}
            </p>
          )}
          {!report && a.headlines.length > 0 && <p className="muted small">Suggested headlines; tick or change them beside the report on the Write screen.</p>}
          <details open={props.open}>
            <summary className="small">All grades</summary>
            <GradeGrid rows={rows} a={a} />
            <button className="btn ghost sm danger" style={{ marginTop: 6 }}
              onClick={() => confirm(`Remove ${knownAs(p)}'s grades for ${cycle.name}?`) && clearGradeSheet(p.id, cycle.id)}>
              <Icon name="trash" size={13} /> Remove these grades
            </button>
          </details>
        </>
      )}
    </section>
  );
}

function HeadlineText({ h }: { h: Headline }) {
  const [cls, label] = TONE[h.tone];
  return (
    <span className="head">
      <span className={`pill ${cls}`}>{label}</span>
      <span>{h.text}</span>
    </span>
  );
}

const short = (k: string) => (k.length > 13 ? `${k.slice(0, 11)}…` : k);

export function GradeGrid({ rows, a }: { rows: SheetRow[]; a: Analysis }) {
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="gradegrid tint">
        <thead>
          <tr><th>Subject</th>{a.keys.map((k) => <th key={k} title={k}>{short(k)}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.subject}>
              <td title={r.author ? `By ${r.author}` : undefined}>{r.subject}</td>
              {a.keys.map((k) => {
                const v = r.grades[k] ?? '';
                const n = Number(v);
                const tint = a.usable.includes(k) && Number.isInteger(n) && n >= 1 && n <= 5 ? `g${n}` : '';
                return <td key={k} className={tint}>{v || '–'}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Paste a pupil's grade summary from iSAMS, check what was read, and save it. */
export function GradePaste(props: { pupil: Pupil; cycle: Cycle; onClose: () => void; next?: () => void }) {
  const d = useData();
  const { pupil: p, cycle } = props;
  const [text, setText] = useState('');
  const rows = useMemo(() => parseGradeSheet(text), [text]);
  const a = useMemo(() => analyse(rows), [rows]);
  const named = useMemo(() => (text.trim() ? namesIn(text, d.pupils) : []), [text, d.pupils]);
  const wrong = named.length > 0 && !named.some((x) => x.id === p.id);
  const had = useMemo(() => sheetFor(d, p.id, cycle.id).length, [d.reports, p.id, cycle.id]); // eslint-disable-line
  const offScale = a.keys.filter((k) => !a.usable.includes(k));
  const save = async (andNext: boolean) => {
    if (!rows.length) return;
    await saveGradeSheet(p.id, cycle.id, rows);
    d.toast(`Grades saved for ${fullName(p)}: ${rows.length} subjects`);
    if (andNext && props.next) props.next();
    else props.onClose();
  };
  const keys = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      save(!!props.next);
    }
  };

  return (
    <Dialog title={`Grades for ${fullName(p)}`} onClose={props.onClose}
      head={<span className="muted small grow">{cycle.name}</span>}
      footer={<>
        <span className="muted small"><kbd>⌘</kbd> <kbd>Enter</kbd> {props.next ? 'saves and moves to the next pupil' : 'saves'}</span>
        <span className="row">
          <button className="btn" onClick={props.onClose}>Cancel</button>
          <button className={`btn ${props.next ? '' : 'primary'}`} disabled={!rows.length} onClick={() => save(false)}>Save</button>
          {props.next && <button className="btn primary" disabled={!rows.length} onClick={() => save(true)}>Save and next pupil</button>}
        </span>
      </>}>
      <p className="muted small">
        In iSAMS, open {knownAs(p)}'s reports for this cycle, select the subject grades (or the whole page), copy, and paste below.
        Grades run from 1 (best) to 5 (weakest).{had > 0 && ' This replaces the grades already saved for this cycle.'}
      </p>
      <textarea rows={7} autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={keys}
        placeholder={'Report Type ART (3W/AR)\nBy: …\nPreparation: 2\nParticipation: 3\nBehaviour: 3\nAttainment Grade: 3\n…'} />
      {text.trim() && !rows.length && (
        <div className="callout warn">
          No subjects found. The app looks for a line naming the subject, such as <b>Report Type ART (3W/AR)</b>, followed by lines such as <b>Preparation: 2</b>.
        </div>
      )}
      {wrong && (
        <div className="callout warn">
          This text names {list(named.map(fullName))}, not {fullName(p)}. Check it is the right pupil before saving.
        </div>
      )}
      {rows.length > 0 && (
        <>
          <div className="spread">
            <h3>Read {rows.length} subject{rows.length === 1 ? '' : 's'}</h3>
            {offScale.length > 0 && <span className="muted small">{list(offScale)} {offScale.length === 1 ? 'is' : 'are'} not on the 1 to 5 scale, so shown but not used for headlines.</span>}
          </div>
          {a.headlines.length > 0 ? (
            <ul className="heads">
              {a.headlines.filter((h) => a.picked.includes(h.id)).map((h) => <li key={h.id} className="on"><HeadlineText h={h} /></li>)}
            </ul>
          ) : a.note && <p className="small">{a.note}</p>}
          <GradeGrid rows={rows} a={a} />
        </>
      )}
    </Dialog>
  );
}
