import { useEffect, useMemo, useRef, useState } from 'react';
import type { Sel } from '../App';
import { db, ensureReports, today, uid } from '../db';
import { gradesBefore, lastTargetFor, notesFor, previousReports, subjectReports } from '../lib/brief';
import { measure, runChecks, worst, type Issue } from '../lib/checks';
import { gradeChanges, targetOf } from '../lib/progress';
import { learnLesson, personalise, phraseBank } from '../lib/voice';
import { fullName, KIND_LABEL, knownAs, VERDICT_LABEL, type Cycle, type Group, type Pupil, type Report, type Verdict } from '../types';
import { byName, Change, Commit, copyText, Icon, Seg, useData } from '../ui';
import { FollowedUp, WithTarget } from './History';
import { DraftDialog } from './Draft';
import { PronounControl } from './Pronouns';

type Tab = 'checks' | 'then' | 'subjects' | 'phrases';

export function Write({ sel, setSel }: { sel: Sel; setSel: (s: Sel) => void }) {
  const d = useData();
  const cycle = d.cycleMap.get(sel.cycleId) ?? d.current;
  const group = d.groupMap.get(sel.groupId) ?? d.groups[0];
  const [filter, setFilter] = useState<'all' | 'open'>('all');
  const [tab, setTab] = useState<Tab>('checks');
  const [drafting, setDrafting] = useState<'set' | 'one' | null>(null);
  const [rev, setRev] = useState(0);

  useEffect(() => {
    if (cycle && group) ensureReports(cycle.id, group, d.settings.voice.teacherName);
  }, [cycle?.id, group?.id, group?.pupilIds.length]); // eslint-disable-line

  const rows = useMemo(() => {
    if (!cycle || !group) return [];
    return d.reports
      .filter((r) => r.cycleId === cycle.id && r.groupId === group.id && r.mine && d.pupilMap.has(r.pupilId))
      .map((r) => ({ r, p: d.pupilMap.get(r.pupilId)! }))
      .sort((a, b) => byName(a.p, b.p));
  }, [d.reports, d.pupilMap, cycle?.id, group?.id]); // eslint-disable-line

  const roster = useMemo(() => rows.map((x) => x.p), [rows]);
  const issues = useMemo(() => {
    const m = new Map<string, Issue[]>();
    if (!cycle || !group) return m;
    for (const { r, p } of rows) {
      const last = lastTargetFor(d, r, cycle);
      m.set(
        r.id,
        runChecks(r.text, {
          pupil: p, roster, limit: cycle.limits[group.kind], kind: group.kind, banned: d.settings.voice.banned,
          others: rows.filter((x) => x.r.id !== r.id).map((x) => ({ name: knownAs(x.p), text: x.r.text })),
          previous: last?.prev.text,
          unreviewedTarget: last && !last.review ? last.target : undefined,
        }),
      );
    }
    return m;
  }, [rows, cycle, group, d.settings.voice.banned, d.reports]); // eslint-disable-line

  if (!cycle || !group)
    return (
      <div className="page">
        <div className="empty card">
          <h2>Nothing to write yet</h2>
          <p>Import a class list from iSAMS and add a report cycle, or load the demonstration set to look around.</p>
          <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
            <button className="btn primary" onClick={() => d.go('import')}>Import from iSAMS</button>
            <button className="btn" onClick={() => d.go('settings')}>Add a cycle</button>
          </div>
        </div>
      </div>
    );

  const active = rows.find((x) => x.p.id === sel.pupilId) ?? rows[0];
  const shown = rows.filter((x) => filter === 'all' || x.r.status !== 'final');
  const done = rows.filter((x) => x.r.status === 'final').length;
  const drafted = rows.filter((x) => x.r.status === 'draft').length;
  const move = (step: number) => {
    const i = rows.findIndex((x) => x.r.id === active?.r.id);
    const next = rows[i + step];
    if (next) setSel({ ...sel, cycleId: cycle.id, groupId: group.id, pupilId: next.p.id });
  };
  const hasSubjects = group.kind !== 'subject';

  return (
    <div className="write">
      <div className="wbar">
        <select aria-label="Set" value={group.id} onChange={(e) => setSel({ cycleId: cycle.id, groupId: e.target.value, pupilId: '' })}>
          {(['subject', 'tutor', 'house'] as const).map((k) => {
            const gs = d.groups.filter((g) => g.kind === k);
            return gs.length ? (
              <optgroup key={k} label={`${KIND_LABEL[k]} reports`}>
                {gs.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </optgroup>
            ) : null;
          })}
        </select>
        <select aria-label="Cycle" value={cycle.id} onChange={(e) => setSel({ ...sel, groupId: group.id, cycleId: e.target.value })}>
          {d.cycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <div style={{ width: 150 }} className="bar" title={`${done} final, ${drafted} in draft`}>
          <i style={{ width: `${(done / Math.max(rows.length, 1)) * 100}%` }} />
          <i className="d" style={{ width: `${(drafted / Math.max(rows.length, 1)) * 100}%` }} />
        </div>
        <span className="muted small">{done} of {rows.length} final</span>
        <div className="grow" />
        <button className="btn primary" onClick={() => setDrafting('set')} disabled={!rows.length}>
          <Icon name="spark" /> Draft the set
        </button>
      </div>

      <div className="rail">
        <div className="tabs">
          <Seg value={filter} onChange={setFilter} options={[['all', `All ${rows.length}`], ['open', `To finish ${rows.length - done}`]]} />
        </div>
        {shown.map(({ r, p }) => {
          const w = worst(issues.get(r.id) ?? []);
          const n = (issues.get(r.id) ?? []).filter((i) => i.level !== 'info').length;
          return (
            <button key={r.id} className={`pitem ${active?.r.id === r.id ? 'on' : ''}`} onClick={() => setSel({ cycleId: cycle.id, groupId: group.id, pupilId: p.id })}>
              <span className={`dot ${r.status}`} title={r.status} />
              <span className="nm"><b>{p.surname}</b>, {knownAs(p)}</span>
              {w && <span className={`flag ${w}`} title={`${n} to check`}>{n}</span>}
            </button>
          );
        })}
        {!rows.length && <p className="muted small" style={{ padding: 14 }}>This set has no pupils. Add them under Pupils and sets.</p>}
      </div>

      {active ? (
        <Desk key={`${active.r.id}:${rev}`} cycle={cycle} group={group} report={active.r} pupil={active.p}
          issues={issues.get(active.r.id) ?? []} move={move} onRedraft={() => setDrafting('one')} />
      ) : <div className="desk" />}

      <div className="panel">
        {active && (
          <>
            <div className="tabs">
              <Seg value={tab === 'subjects' && !hasSubjects ? 'checks' : tab} onChange={setTab}
                options={[
                  ['checks', `Checks${(issues.get(active.r.id) ?? []).length ? ` ${(issues.get(active.r.id) ?? []).length}` : ''}`],
                  ['then', 'History'],
                  ...(hasSubjects ? ([['subjects', 'Subjects']] as [Tab, string][]) : []),
                  ['phrases', 'Phrases'],
                ]} />
            </div>
            <div className="body">
              {(tab === 'checks' || (tab === 'subjects' && !hasSubjects)) && <Checks issues={issues.get(active.r.id) ?? []} report={active.r} />}
              {tab === 'then' && <ThenNow report={active.r} pupil={active.p} cycle={cycle} />}
              {tab === 'subjects' && hasSubjects && <Subjects report={active.r} cycle={cycle} />}
              {tab === 'phrases' && <Phrases report={active.r} pupil={active.p} onInsert={() => setRev(rev + 1)} />}
            </div>
          </>
        )}
      </div>

      {drafting && active && (
        <DraftDialog cycle={cycle} group={group} reports={rows.map((x) => x.r)} single={drafting === 'one' ? active.r : undefined}
          onClose={() => setDrafting(null)} onApplied={() => setRev((r) => r + 1)} />
      )}
    </div>
  );
}

function Desk(props: { cycle: Cycle; group: Group; report: Report; pupil: Pupil; issues: Issue[]; move: (n: number) => void; onRedraft: () => void }) {
  const d = useData();
  const { report: r, pupil: p, cycle, group } = props;
  const [text, setText] = useState(r.text);
  const [note, setNote] = useState('');
  const ta = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<number>(undefined);
  const latest = useRef(text);
  const limit = cycle.limits[group.kind];
  const m = measure(text, limit);
  const notes = notesFor(d, r, cycle);

  const saved = useRef(r.text);
  const written = useRef(new Set<string>());
  // Adopt text that arrives from elsewhere (a pasted draft, an inserted phrase),
  // but ignore the echo of our own saves so typing is never interrupted.
  useEffect(() => {
    if (written.current.delete(r.text) || r.text === saved.current) return;
    saved.current = r.text;
    latest.current = r.text;
    setText(r.text);
  }, [r.text]);
  const flush = () => {
    clearTimeout(timer.current);
    const v = latest.current;
    if (v === saved.current) return;
    saved.current = v;
    written.current.add(v);
    // Status is worked out from the stored record, never from a stale render.
    db.reports.where('id').equals(r.id).modify((rep) => {
      rep.text = v;
      rep.updatedAt = Date.now();
      rep.copied = false;
      if (!v.trim()) rep.status = 'todo';
      else if (rep.status === 'todo') rep.status = 'draft';
    });
  };
  useEffect(() => flush, []); // eslint-disable-line -- save on leaving the pupil
  useEffect(() => {
    const el = ta.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${Math.max(250, el.scrollHeight)}px`;
    }
  }, [text]);

  const change = (v: string) => {
    setText(v);
    latest.current = v;
    clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 350);
  };
  const finalise = async () => {
    clearTimeout(timer.current);
    saved.current = latest.current;
    written.current.add(latest.current);
    const final = r.status === 'final';
    await db.reports.update(r.id, { status: final ? 'draft' : 'final', text: latest.current, updatedAt: Date.now() });
    if (!final) {
      const lesson = learnLesson(r.aiDraft, latest.current);
      if (lesson) await db.lessons.add({ id: uid(), pupilId: p.id, date: new Date().toISOString(), ...lesson });
      props.move(1);
    }
  };
  const blocking = props.issues.filter((i) => i.level === 'error').length;
  const keys = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); finalise(); }
    if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); props.move(1); }
    if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); props.move(-1); }
  };
  const setGrade = (k: string, v: string) => db.reports.update(r.id, { grades: { ...r.grades, [k]: v } });

  return (
    <div className="desk" onKeyDown={keys}>
      <div className="desk-in">
        <div className="spread">
          <div>
            <h1>{fullName(p)}</h1>
            <p className="muted" style={{ marginTop: 4 }}>
              {[p.year && `Year ${p.year}`, p.form, p.house, group.subject || KIND_LABEL[group.kind]].filter(Boolean).join(' · ')}

            </p>
          </div>
          <span className="row" style={{ flexWrap: 'nowrap' }}>
          <PronounControl pupil={p} />
          <span className={`pill ${r.status === 'final' ? 'ok' : r.status === 'draft' ? 'warn' : ''}`}>
            {r.status === 'final' ? 'Final' : r.status === 'draft' ? 'In draft' : 'Not started'}
          </span>
          </span>
        </div>

        <div className="chips" style={{ marginTop: 14 }}>
          {Object.entries(r.grades).map(([k, v]) => (
            <label key={k} className="chip"><span>{k}</span>
              <input defaultValue={v} onBlur={(e) => e.target.value !== v && setGrade(k, e.target.value)} aria-label={k} />
            </label>
          ))}
          <button className="btn ghost sm" onClick={() => { const k = prompt('Name of the grade (for example Effort)'); if (k?.trim()) setGrade(k.trim(), ''); }}>
            <Icon name="plus" size={13} /> Grade
          </button>
        </div>

        <LastTarget report={r} cycle={cycle} />

        <div className="evidence">
          <div className="spread">
            <h3>Notes this term</h3>
          </div>
          {notes.length ? (
            <ul>{notes.map((n) => <li key={n.id}><time>{n.date.slice(5).split('-').reverse().join('/')}</time>{n.text}</li>)}</ul>
          ) : (
            <p className="muted small" style={{ margin: '6px 0' }}>Nothing recorded. One or two specific moments make all the difference to a draft.</p>
          )}
          <form className="row" onSubmit={async (e) => {
            e.preventDefault();
            if (!note.trim()) return;
            await db.notes.add({ id: uid(), pupilId: p.id, date: today(), text: note.trim(), context: group.kind === 'subject' ? group.subject : group.kind === 'tutor' ? 'Tutor' : 'House' });
            setNote('');
          }}>
            <input type="text" className="grow" value={note} onChange={(e) => setNote(e.target.value)} placeholder={`Add a note about ${knownAs(p)}`} />
            <button className="btn sm" disabled={!note.trim()}>Add</button>
          </form>
        </div>

        {r.query && (
          <div className="callout warn" style={{ marginBottom: 12 }}>
            <div className="spread">
              <span><b>The draft came back with a question:</b> {r.query}</span>
              <button className="btn ghost sm" onClick={() => db.reports.update(r.id, { query: '' })}>Dismiss</button>
            </div>
          </div>
        )}

        <div className="paper">
          <textarea ref={ta} value={text} lang="en-GB" spellCheck autoFocus onChange={(e) => change(e.target.value)} onBlur={flush}
            placeholder={`Write ${knownAs(p)}'s report here, or use Draft the set for a first version in your voice.`} />
          <footer>
            <span className={`meter ${m.over ? 'over' : ''}`}>{m.n} / {m.max} {m.unit}</span>
            <div className="grow" />
            <button className="btn ghost sm" onClick={props.onRedraft} title="Build a prompt to redraft this one report"><Icon name="spark" size={14} /> Redraft</button>
            <button className="btn ghost sm" disabled={!text.trim()} onClick={async () => { await copyText(text.trim()); db.reports.update(r.id, { copied: true }); d.toast('Report copied'); }}>
              <Icon name="copy" size={14} /> Copy
            </button>
            <button className={`btn sm ${r.status === 'final' ? '' : 'primary'}`} disabled={!text.trim() || (r.status !== 'final' && blocking > 0)}
              title={blocking && r.status !== 'final' ? 'Resolve the red checks first' : ''} onClick={finalise}>
              {r.status === 'final' ? 'Reopen' : <>Mark final <kbd>⌘↵</kbd></>}
            </button>
          </footer>
        </div>
        <p className="muted small" style={{ marginTop: 10 }}>
          <kbd>Alt</kbd> <kbd>↓</kbd> next pupil · <kbd>Alt</kbd> <kbd>↑</kbd> previous · saved automatically
        </p>
      </div>
    </div>
  );
}

function Checks({ issues, report }: { issues: Issue[]; report: Report }) {
  if (!report.text.trim()) return <p className="muted">Checks appear as you write: names, pronouns, length, repeated phrases across the set, wording that reads as machine-written, and whether there is a target.</p>;
  if (!issues.length) return <div className="callout ok"><b>Nothing to flag.</b> Names, pronouns, length, repetition and wording all look sound.</div>;
  const order = { error: 0, warn: 1, info: 2 };
  return (
    <>
      {[...issues].sort((a, b) => order[a.level] - order[b.level]).map((i) => (
        <div key={i.id} className={`issue ${i.level}`}>
          <i />
          <div>{i.msg}{i.detail && <pre>{i.detail}</pre>}</div>
        </div>
      ))}
      <p className="muted small">Red items must be resolved before a report can be marked final. Spelling is underlined in the editor by your browser.</p>
    </>
  );
}

function GradeLine({ g, before }: { g: Record<string, string>; before?: Record<string, string> }) {
  const d = useData();
  const e = Object.entries(g).filter(([, v]) => v);
  const changes = new Map(gradeChanges(g, before ?? {}, d.settings.gradeScales).map((c) => [c.key, c]));
  return e.length ? (
    <span className="muted">
      {e.map(([k, v], i) => {
        const c = changes.get(k);
        return <span key={k}>{i > 0 && ' · '}{k} {v}{c && <Change dir={c.dir} before={c.before} />}</span>;
      })}
    </span>
  ) : null;
}

const VERDICTS = (Object.keys(VERDICT_LABEL) as Verdict[]).map((v) => [v, VERDICT_LABEL[v]] as [Verdict | '', string]);

/** Last report's target beside the new one, with the teacher's verdict on it, which goes into the next draft. */
function LastTarget({ report: r, cycle }: { report: Report; cycle: Cycle }) {
  const d = useData();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const last = lastTargetFor(d, r, cycle);
  if (!last) return null;
  const { prev, target, review } = last;
  const save = async (text: string) => {
    const t = text.trim();
    await db.reports.update(prev.id, { target: t });
    if (review) await db.reports.update(r.id, { review: t ? { ...review, target: t } : undefined });
    setEditing(false);
  };
  const judge = (v: Verdict | '') =>
    db.reports.update(r.id, { review: v && v !== review?.verdict ? { from: prev.id, target, verdict: v, note: review?.note ?? '' } : undefined });
  return (
    <div className="evidence target">
      <div className="spread">
        <h3>Last time's target<small>{last.cycle}{!prev.mine && prev.author ? ` · ${prev.author}` : ''}</small></h3>
        {!editing && (
          <button className="btn ghost sm" onClick={() => { setDraft(target); setEditing(true); }}
            title={target ? 'The app picked this sentence out of the last report; correct it if it chose wrongly' : 'Type the target the last report set'}>
            {target ? 'Correct' : 'Add it'}
          </button>
        )}
      </div>
      {editing ? (
        <form className="row" style={{ margin: '6px 0' }} onSubmit={(e) => { e.preventDefault(); save(draft); }}>
          <input type="text" className="grow" autoFocus value={draft} onChange={(e) => setDraft(e.target.value)}
            placeholder="The target as set last time; leave empty if there was none" />
          <button className="btn sm primary">Save</button>
          <button type="button" className="btn sm ghost" onClick={() => setEditing(false)}>Cancel</button>
        </form>
      ) : target ? (
        <p className="past">{target}</p>
      ) : (
        <p className="muted small" style={{ margin: '6px 0' }}>No target found in the {last.cycle} report.</p>
      )}
      {target && !editing && (
        <div className="stack" style={{ gap: 6 }}>
          <div className="row">
            <Seg<Verdict | ''> value={review?.verdict ?? ''} onChange={judge} options={VERDICTS} />
            {!review && <span className="muted small">Was it met? Your answer goes into the next draft.</span>}
          </div>
          {review && (
            <Commit value={review.note} placeholder="What shows it? (optional; goes into the draft)"
              onCommit={(v) => db.reports.update(r.id, { review: { ...review, note: v.trim() } })} />
          )}
        </div>
      )}
    </div>
  );
}

function ThenNow({ report, pupil, cycle }: { report: Report; pupil: Pupil; cycle: Cycle }) {
  const d = useData();
  const prev = previousReports(d, report, cycle);
  const graded = [report, ...prev];
  const keys = [...new Set(graded.flatMap((r) => Object.keys(r.grades)))];
  const series = [...prev.slice(0, 4)].reverse();
  const before = gradesBefore(d, report, cycle);
  const changes = new Map(gradeChanges(report.grades, before?.grades ?? {}, d.settings.gradeScales).map((c) => [c.key, c]));
  const elsewhere = d.reports
    .filter((x) => x.pupilId === pupil.id && x.text.trim() && x.id !== report.id && !prev.includes(x) && (d.cycleMap.get(x.cycleId)?.date ?? '') < cycle.date)
    .sort((a, b) => (d.cycleMap.get(b.cycleId)?.date ?? '').localeCompare(d.cycleMap.get(a.cycleId)?.date ?? ''));
  if (!prev.length && !elsewhere.length)
    return <p className="muted">No earlier reports for {knownAs(pupil)}. Import past reports from iSAMS and they will appear here beside the new one.</p>;
  return (
    <>
      {keys.length > 0 && series.length > 0 && (
        <table className="gradegrid">
          <thead><tr><th /> {series.map((r) => <th key={r.id}>{d.cycleMap.get(r.cycleId)?.name.replace(/\s*\(demo\)/, '')}</th>)}<th>Now</th></tr></thead>
          <tbody>
            {keys.map((k) => {
              const c = changes.get(k);
              return (
                <tr key={k}>
                  <td>{k}</td>
                  {series.map((r) => <td key={r.id}>{r.grades[k] || '–'}</td>)}
                  <td><b>{report.grades[k] || '–'}</b>{c && <Change dir={c.dir} before={c.before} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {prev.map((r) => (
        <div key={r.id}>
          <div className="past-h"><b>{d.cycleMap.get(r.cycleId)?.name}{!r.mine && r.author ? ` · ${r.author}` : ''}</b><GradeLine g={r.grades} /></div>
          <p className="past"><WithTarget text={r.text} target={targetOf(r)} /></p>
          <FollowedUp d={d} report={r} />
        </div>
      ))}
      {elsewhere.length > 0 && <h3>Other earlier reports</h3>}
      {elsewhere.slice(0, 12).map((r) => (
        <details key={r.id}>
          <summary className="small"><b>{r.subject || KIND_LABEL[r.kind]}</b> · {d.cycleMap.get(r.cycleId)?.name}{r.author && !r.mine ? ` · ${r.author}` : ''}</summary>
          <p className="past" style={{ marginTop: 4 }}>{r.text}</p>
        </details>
      ))}
    </>
  );
}

function Subjects({ report, cycle }: { report: Report; cycle: Cycle }) {
  const d = useData();
  const list = subjectReports(d, report);
  if (!list.length)
    return <p className="muted">No subject reports for this cycle yet. Import this cycle's subject reports from iSAMS and they will be shown here and used when drafting.</p>;
  return (
    <>
      {list.map((r) => (
        <div key={r.id}>
          <div className="past-h"><b>{r.subject || 'Subject'}</b><GradeLine g={r.grades} before={gradesBefore(d, r, cycle)?.grades} /></div>
          <p className="past">{r.text}</p>
        </div>
      ))}
    </>
  );
}

function Phrases({ report, pupil, onInsert }: { report: Report; pupil: Pupil; onInsert: () => void }) {
  const d = useData();
  const [q, setQ] = useState('');
  const bank = useMemo(() => phraseBank(d.reports.filter((r) => r.mine && r.status === 'final' && r.id !== report.id), d.pupilMap), [d.reports, d.pupilMap, report.id]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = bank.filter((p) => words.every((w) => p.text.toLowerCase().includes(w))).slice(0, 40);
  return (
    <>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search sentences you have written before" />
      {!bank.length && <p className="muted">Your phrase bank fills itself from reports you have written or imported as your own.</p>}
      {hits.map((p) => (
        <button key={p.text} className="phrase" title="Add to the end of this report"
          onClick={async () => {
            const cur = (await db.reports.get(report.id))?.text ?? '';
            await db.reports.update(report.id, { text: `${cur.trimEnd()} ${personalise(p.text, pupil)}`.trim(), status: report.status === 'todo' ? 'draft' : report.status, updatedAt: Date.now() });
            onInsert();
          }}>
          {personalise(p.text, pupil)}
        </button>
      ))}
      {bank.length > 0 && <p className="muted small">Click a sentence to add it to the report. Reused sentences are flagged if they repeat across this set.</p>}
    </>
  );
}
