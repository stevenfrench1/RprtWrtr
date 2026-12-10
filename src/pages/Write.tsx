import { useEffect, useMemo, useRef, useState } from 'react';
import type { Sel } from '../App';
import { db, ensureReports, today, uid } from '../db';
import { gradesBefore, lastTargetFor, myWriting, notesFor, previousReports, siblingReports, subjectReports } from '../lib/brief';
import { finalisable, measure, runChecks, worst, type Issue } from '../lib/checks';
import { gradeChanges, targetOf } from '../lib/progress';
import { looksPast } from '../lib/setup';
import { fileParts, fieldsFor } from '../lib/templates';
import { setSiblings, siblingsOf, suggestionsFor } from '../lib/siblings';
import { learnLesson, personalise, phraseBank } from '../lib/voice';
import { cycleEnd, cycleLabel, fullName, gradeList, KIND_LABEL, KINDS, knownAs, rules, ruleSummary, VERDICT_LABEL, type Cycle, type Group, type Kind, type Pupil, type Report, type Rule, type Verdict } from '../types';
import { byName, Change, Commit, copyText, Icon, Seg, useData } from '../ui';
import { DescriptorsButton } from './Descriptors';
import { areaOf, describe } from '../lib/descriptors';
import { closedOn, confirmReopen, CycleDialog } from './Cycle';
import { FollowedUp, WithTarget } from './History';
import { DraftDialog } from './Draft';
import { AcademicPicture, GradePaste } from './Grades';
import { PronounControl } from './Pronouns';
import { SetUp } from './SetUp';

type Tab = 'evidence' | 'then' | 'subjects' | 'sibling' | 'phrases';

export function Write({ sel, setSel }: { sel: Sel; setSel: (s: Sel) => void }) {
  const d = useData();
  const cycle = d.cycleMap.get(sel.cycleId) ?? d.current;
  const R = rules(cycle?.limits);
  // The report type comes from the chosen set, or the type last picked, or the first type this cycle that has sets.
  const chosen = d.groupMap.get(sel.groupId);
  const kind: Kind = chosen?.kind ?? sel.kind ?? KINDS.find((k) => R[k].on && d.groups.some((g) => g.kind === k)) ?? KINDS.find((k) => d.groups.some((g) => g.kind === k)) ?? 'subject';
  const sets = d.groups.filter((g) => g.kind === kind);
  const group = chosen ?? sets[0];
  const setup = R[kind];
  // Writing needs a set and a cycle. Pupils can arrive with neither, and past reports bring only last
  // term's cycle, which new reports should not be written into unless it is picked on purpose.
  // Worked out first, so no blank reports are made in that cycle while the set-up screen is showing.
  const pastOnly = !!cycle && !sel.cycleId && looksPast(cycle, d.reports, today());
  const live = !!cycle && !!group && setup.on && !pastOnly;
  // A closed cycle is archived: its reports can be read and copied, not changed.
  const closed = !!cycle?.closed;
  const [filter, setFilter] = useState<'all' | 'open'>('all');
  const [yearPick, setYearPick] = useState('');
  const [tab, setTab] = useState<Tab>('evidence');
  const [drafting, setDrafting] = useState<'set' | 'one' | 'fix' | null>(null);
  const [pasting, setPasting] = useState(false);
  const [editing, setEditing] = useState<'edit' | 'new' | null>(null);
  const [rev, setRev] = useState(0);

  useEffect(() => {
    if (live && !closed) ensureReports(cycle.id, group, d.settings.voice.teacherName, gradeList(setup));
  }, [cycle?.id, group?.id, group?.pupilIds.length, live, closed, setup.grades]); // eslint-disable-line

  // A set whose pupils come from one iSAMS file per year group is listed year group by year group.
  const parts = useMemo(() => (live ? fileParts(d.templates, cycle.id, group.id) : []), [d.templates, cycle?.id, group?.id, live]); // eslint-disable-line
  const partOf = (pupilId: string) => {
    const i = parts.findIndex((x) => x.pupilIds.has(pupilId));
    return i < 0 ? parts.length : i;
  };
  const rows = useMemo(() => {
    if (!live) return [];
    return d.reports
      .filter((r) => r.cycleId === cycle.id && r.groupId === group.id && r.mine && d.pupilMap.has(r.pupilId))
      .map((r) => ({ r, p: d.pupilMap.get(r.pupilId)! }))
      .sort((a, b) => partOf(a.p.id) - partOf(b.p.id) || byName(a.p, b.p));
  }, [d.reports, d.pupilMap, cycle?.id, group?.id, live, parts]); // eslint-disable-line
  const year = parts.some((x) => x.label === yearPick) ? yearPick : '';
  const partName = (pupilId: string) => parts[partOf(pupilId)]?.label ?? 'Not in any file';

  const roster = useMemo(() => rows.map((x) => x.p), [rows]);
  const issues = useMemo(() => {
    const m = new Map<string, Issue[]>();
    if (!live) return m;
    for (const { r, p } of rows) {
      const last = lastTargetFor(d, r, cycle);
      m.set(
        r.id,
        runChecks(r.text, {
          pupil: p, roster, limit: setup, kind: group.kind, banned: d.settings.voice.banned, grades: r.grades,
          others: rows.filter((x) => x.r.id !== r.id).map((x) => ({ name: knownAs(x.p), text: x.r.text })),
          previous: last?.prev.text,
          unreviewedTarget: last && !last.review ? last.target : undefined,
          siblings: siblingReports(d, r).filter((x) => x.id !== r.id),
        }),
      );
    }
    return m;
  }, [rows, cycle, group, setup, d.settings.voice.banned, d.reports, d.pupils]); // eslint-disable-line

  if (!cycle || !d.groups.length || pastOnly)
    return <SetUp cycle={cycle} picked={!!sel.cycleId} onUseCycle={(id) => setSel({ ...sel, cycleId: id })} />;

  const inYear = year ? rows.filter((x) => partName(x.p.id) === year) : rows;
  const active = rows.find((x) => x.p.id === sel.pupilId) ?? inYear[0];
  const shown = inYear.filter((x) => filter === 'all' || x.r.status !== 'final');
  const doneIn = inYear.filter((x) => x.r.status === 'final').length;
  const done = rows.filter((x) => x.r.status === 'final').length;
  const drafted = rows.filter((x) => x.r.status === 'draft').length;
  // Drafts in view that pass their checks can be marked final in one go, as when a filled iSAMS file was dropped in.
  const bulk = closed ? { ready: [], held: [] } : finalisable(inYear, issues);
  // Drafts outside the length band (under 90% of the hard limit, or over it), to bring in with one short prompt.
  const offLength = closed ? [] : inYear.filter((x) => x.r.status === 'draft' && x.r.text.trim() && ['short', 'over'].includes(measure(x.r.text.trim(), setup).state));
  const markAllFinal = async () => {
    const n = bulk.ready.length;
    const kept = bulk.held.length ? ` ${bulk.held.length} with red checks will stay in draft.` : '';
    if (!confirm(`Mark ${n} draft${n === 1 ? '' : 's'} final?${kept} Any of them can be reopened.`)) return;
    const now = Date.now();
    await db.transaction('rw', [db.reports, db.lessons], async () => {
      for (const { r, p } of bulk.ready) {
        await db.reports.update(r.id, { status: 'final', updatedAt: now });
        const lesson = learnLesson(r.aiDraft, r.text);
        if (lesson) await db.lessons.add({ id: uid(), pupilId: p.id, date: new Date(now).toISOString(), ...lesson });
      }
    });
    d.toast(`Marked ${n} final${bulk.held.length ? `; ${bulk.held.length} kept in draft for red checks` : ''}`);
  };
  const move = (step: number) => {
    const i = inYear.findIndex((x) => x.r.id === active?.r.id);
    const next = inYear[i + step];
    if (next && group) setSel({ ...sel, cycleId: cycle.id, groupId: group.id, pupilId: next.p.id });
  };
  const hasSubjects = kind !== 'subject';
  const hasSibling = !!active && siblingsOf(active.p, d.pupils).length > 0;
  const hasNext = !!active && inYear.findIndex((x) => x.r.id === active.r.id) < inYear.length - 1;
  const pickKind = (k: Kind) => setSel({ cycleId: cycle.id, groupId: d.groups.find((g) => g.kind === k)?.id ?? '', pupilId: '', kind: k });

  return (
    <div className="write">
      <div className="wbar">
        <select aria-label="Cycle" value={cycle.id} onChange={(e) => setSel({ ...sel, groupId: group?.id ?? '', cycleId: e.target.value, kind })}>
          {d.cycles.map((c) => <option key={c.id} value={c.id}>{cycleLabel(c)}</option>)}
        </select>
        <Seg value={kind} onChange={pickKind} options={KINDS.map((k) => [k, R[k].on ? KIND_LABEL[k] : `${KIND_LABEL[k]} (off)`])} />
        {sets.length > 0 && (
          <select aria-label="Set" value={group?.id} onChange={(e) => setSel({ cycleId: cycle.id, groupId: e.target.value, pupilId: '', kind })}>
            {sets.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        )}
        {live && (
          <>
            <div style={{ width: 90 }} className="bar" title={`${done} of ${rows.length} final, ${drafted} in draft`}>
              <i style={{ width: `${(done / Math.max(rows.length, 1)) * 100}%` }} />
              <i className="d" style={{ width: `${(drafted / Math.max(rows.length, 1)) * 100}%` }} />
            </div>
          </>
        )}
        {closed && (
          <>
            <span className="pill" title={`${closedOn(cycle)}. Its reports are kept as they stand, as history for later cycles.`}><Icon name="lock" size={11} /> Archived</span>
            <button className="btn sm" onClick={() => confirmReopen(cycle, d.cycles, d.toast)}>Reopen</button>
          </>
        )}
        <div className="grow" />
        {d.templates.some((t) => t.cycleId === cycle.id && t.sheets.some((s) => s.groupId === group.id)) && (
          <button className="btn" onClick={() => d.go('export')} title="Fill in the iSAMS template with the reports marked final">
            <Icon name="up" /> iSAMS file
          </button>
        )}
        {!closed && (
          <button className="btn ghost sm" onClick={() => setEditing('edit')} aria-label="Cycle settings"
            title={`${KIND_LABEL[kind]} reports in ${cycle.name}: ${ruleSummary(setup)}. Click to change the cycle's settings.`}>
            <Icon name="cog" size={15} />
          </button>
        )}
        <button className="btn primary" onClick={() => setDrafting('set')} disabled={!inYear.length || closed}
          title={closed ? `${cycle.name} is closed; reopen it to draft` : undefined}>
          <Icon name="spark" /> {year ? `Draft the ${year}` : 'Draft the set'}
        </button>
      </div>

      {!live ? (
        <div className="write-empty">
          {!setup.on ? (
            <div className="empty card">
              <h2>{KIND_LABEL[kind]} reports are not part of {cycle.name}</h2>
              <p>The cycle's settings leave them out.{closed ? '' : ' Include them to write them this time.'}</p>
              {!closed && <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
                <button className="btn primary" onClick={() => db.cycles.update(cycle.id, { limits: { ...R, [kind]: { ...setup, on: true } } })}>Include {KIND_LABEL[kind]} reports</button>
                <button className="btn" onClick={() => setEditing('edit')}>Cycle settings</button>
              </div>}
            </div>
          ) : (
            <div className="empty card">
              <h2>No {KIND_LABEL[kind]} sets yet</h2>
              <p>Import a class list from iSAMS as {KIND_LABEL[kind]} reports, or make a set under Pupils and sets and choose {KIND_LABEL[kind]} as its type.</p>
              <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
                <button className="btn primary" onClick={() => d.go('import')}>Import from iSAMS</button>
                <button className="btn" onClick={() => d.go('pupils')}>Pupils and sets</button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="rail">
            <div className="tabs stack" style={{ gap: 6 }}>
              {parts.length > 0 && (
                <select aria-label="Year group" value={year} onChange={(e) => setYearPick(e.target.value)} style={{ width: '100%' }}>
                  <option value="">All year groups ({rows.length})</option>
                  {parts.map((x) => <option key={x.label} value={x.label}>{x.label} ({rows.filter((y) => x.pupilIds.has(y.p.id)).length})</option>)}
                </select>
              )}
              <Seg value={filter} onChange={setFilter} options={[['all', `All ${inYear.length}`], ['open', `To finish ${inYear.length - doneIn}`]]} />
              {bulk.ready.length > 0 && (
                <button className="btn sm" style={{ width: '100%', justifyContent: 'center' }} onClick={markAllFinal}
                  title="Mark every draft here final that passes its checks; drafts with red checks stay as they are">
                  <Icon name="check" size={14} /> Mark {bulk.ready.length === 1 ? 'the draft' : `${bulk.ready.length} drafts`} final
                </button>
              )}
              {offLength.length > 0 && (
                <button className="btn sm" style={{ width: '100%', justifyContent: 'center' }} onClick={() => setDrafting('fix')}
                  title="Build one short prompt that brings these drafts within 10% of the hard limit, keeping your wording">
                  <Icon name="spark" size={14} /> Fix length ({offLength.length})
                </button>
              )}
              {bulk.held.length > 0 && <span className="muted small">{bulk.held.length} draft{bulk.held.length === 1 ? ' has' : 's have'} red checks to fix first</span>}
            </div>
            {shown.map(({ r, p }, i) => {
              const w = worst(issues.get(r.id) ?? []);
              const n = (issues.get(r.id) ?? []).filter((i) => i.level !== 'info').length;
              const part = parts.length && !year ? partName(p.id) : '';
              const inPart = part ? rows.filter((x) => partName(x.p.id) === part) : [];
              return (
                <div key={r.id}>
                  {part && (i === 0 || partName(shown[i - 1].p.id) !== part) && (
                    <div className="rail-h">
                      <span>{part}</span>
                      <span className="muted">{inPart.filter((x) => x.r.status === 'final').length} of {inPart.length} final</span>
                    </div>
                  )}
                  <button className={`pitem ${active?.r.id === r.id ? 'on' : ''}`} onClick={() => setSel({ cycleId: cycle.id, groupId: group.id, pupilId: p.id })}>
                    <span className={`dot ${r.status}`} title={r.status} />
                    <span className="nm"><b>{p.surname}</b>, {knownAs(p)}</span>
                    {w && <span className={`flag ${w}`} title={`${n} to check`}>{n}</span>}
                  </button>
                </div>
              );
            })}
            {!rows.length && <p className="muted small" style={{ padding: 14 }}>This set has no pupils. Add them under Pupils and sets.</p>}
          </div>

          {active ? (
            <Desk key={`${active.r.id}:${rev}`} cycle={cycle} group={group} setup={setup} report={active.r} pupil={active.p}
              issues={issues.get(active.r.id) ?? []} move={move} onRedraft={() => setDrafting('one')} onSibling={() => setTab('sibling')} />
          ) : <div className="desk" />}

          <div className="panel">
            {active && (
              <>
                <div className="tabs">
                  <Seg value={(tab === 'subjects' && !hasSubjects) || (tab === 'sibling' && !hasSibling) ? 'evidence' : tab} onChange={setTab}
                    options={[
                      ['evidence', 'Evidence'],
                      ['then', 'History'],
                      ...(hasSubjects ? ([['subjects', 'Subjects']] as [Tab, string][]) : []),
                      ...(hasSibling ? ([['sibling', 'Sibling']] as [Tab, string][]) : []),
                      ['phrases', 'Phrases'],
                    ]} />
                </div>
                <div className="body">
                  {(tab === 'evidence' || (tab === 'subjects' && !hasSubjects) || (tab === 'sibling' && !hasSibling)) && (
                    <Evidence key={active.r.id} report={active.r} pupil={active.p} cycle={cycle} group={group} setup={setup}
                      onPasteGrades={() => setPasting(true)} onSettings={() => setEditing('edit')} />
                  )}
                  {tab === 'then' && <ThenNow report={active.r} pupil={active.p} cycle={cycle} />}
                  {tab === 'subjects' && hasSubjects && <Subjects report={active.r} cycle={cycle} />}
                  {tab === 'sibling' && hasSibling && <Sibling report={active.r} pupil={active.p} />}
                  {tab === 'phrases' && <Phrases report={active.r} pupil={active.p} onInsert={() => setRev(rev + 1)} locked={closed} />}
                </div>
              </>
            )}
          </div>

          {pasting && active && (
            <GradePaste key={active.p.id} pupil={active.p} cycle={cycle} onClose={() => setPasting(false)} next={hasNext ? () => move(1) : undefined} />
          )}
          {drafting && active && (
            <DraftDialog cycle={cycle} group={group} reports={drafting === 'fix' ? offLength.map((x) => x.r) : inYear.map((x) => x.r)}
              single={drafting === 'one' ? active.r : undefined} fix={drafting === 'fix'}
              onClose={() => setDrafting(null)} onApplied={() => setRev((r) => r + 1)} />
          )}
        </>
      )}
      {editing && <CycleDialog cycle={editing === 'edit' ? cycle : undefined} focus={kind} onClose={() => setEditing(null)} />}
    </div>
  );
}

function Desk(props: { cycle: Cycle; group: Group; setup: Rule; report: Report; pupil: Pupil; issues: Issue[]; move: (n: number) => void; onRedraft: () => void; onSibling: () => void }) {
  const d = useData();
  const { report: r, pupil: p, cycle, group, setup } = props;
  const [text, setText] = useState(r.text);
  const ta = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<number>(undefined);
  const latest = useRef(text);
  const m = measure(text.trim(), setup);
  // In a closed cycle the report is archived: shown as it stands, with nothing to change, beside the notes it was written from.
  const locked = !!cycle.closed;
  const sibs = siblingsOf(p, d.pupils);
  const maybe = locked ? [] : suggestionsFor(p, d.pupils);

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
    if (locked) return;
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
  // Grade columns from the iSAMS template come first, as dropdowns of the values iSAMS accepts.
  const tfields = fieldsFor(d.templates, cycle.id, group.id, p.id).filter((f) => f.role === 'grade');
  const gradeKeys = [...new Set([...tfields.map((f) => f.title), ...gradeList(setup), ...Object.keys(r.grades)])];

  return (
    <div className="desk" onKeyDown={keys}>
      <div className="desk-in">
        <div className="spread">
          <div>
            <h1>{fullName(p)}</h1>
            <p className="muted" style={{ marginTop: 4 }}>
              {[p.year && (/^\d+$/.test(p.year.trim()) ? `Year ${p.year.trim()}` : p.year), p.form, p.house, group.subject || KIND_LABEL[group.kind]].filter(Boolean).join(' · ')}
              {sibs.length > 0 && (
                <> · <button className="linkish" onClick={props.onSibling} title="Siblings' reports are drafted to read very differently, and checked against each other">
                  sibling of {sibs.map(knownAs).join(' and ')}
                </button></>
              )}
            </p>
          </div>
          <span className="row" style={{ flexWrap: 'nowrap' }}>
          <PronounControl pupil={p} />
          <span className={`pill ${r.status === 'final' ? 'ok' : r.status === 'draft' ? 'warn' : ''}`}>
            {r.status === 'final' ? 'Final' : r.status === 'draft' ? 'In draft' : 'Not started'}
          </span>
          </span>
        </div>

        {maybe.map((q) => <SiblingAsk key={q.id} a={p} b={q} />)}

        {locked && (
          <div className="callout" style={{ marginTop: 14 }}>
            {closedOn(cycle)}. This report is kept as it stands, as history for later cycles; reopen the cycle to change it.
          </div>
        )}
        <fieldset className="lock" disabled={locked}>
        <div className="chips" style={{ marginTop: 14 }}>
          {gradeKeys.map((k) => {
            const v = r.grades[k] ?? '';
            const f = tfields.find((x) => x.title === k);
            const why = describe(k, v);
            if (f?.options.length) {
              const hit = f.options.find((o) => o.toLowerCase() === v.trim().toLowerCase());
              return (
                <label key={k} className={`chip ${v && !hit ? 'bad' : ''}`} title={why || f.prompt || `One of ${f.options.join(', ')}`}><span>{k}</span>
                  <select value={hit ?? v} onChange={(e) => setGrade(k, e.target.value)} aria-label={k}>
                    <option value="">–</option>
                    {v && !hit && <option value={v}>{v} (not accepted)</option>}
                    {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </label>
              );
            }
            return (
              <label key={k} className="chip" title={why || f?.prompt || undefined}><span>{k}</span>
                <input key={v} defaultValue={v} onBlur={(e) => e.target.value !== v && setGrade(k, e.target.value)} aria-label={k} />
              </label>
            );
          })}
          <button className="btn ghost sm" onClick={() => { const k = prompt('Name of the grade (for example Effort)'); if (k?.trim()) setGrade(k.trim(), ''); }}>
            <Icon name="plus" size={13} /> Grade
          </button>
          {gradeKeys.some((k) => areaOf(k)) && <DescriptorsButton />}
        </div>

        {r.query && (
          <div className="callout warn" style={{ marginTop: 12 }}>
            <div className="spread">
              <span><b>The draft came back with a question:</b> {r.query}</span>
              <button className="btn ghost sm" onClick={() => db.reports.update(r.id, { query: '' })}>Dismiss</button>
            </div>
          </div>
        )}
        </fieldset>

        <div className="paper" style={{ marginTop: 14 }}>
          <textarea ref={ta} value={text} lang="en-GB" spellCheck={!locked} autoFocus={!locked} readOnly={locked} onChange={(e) => change(e.target.value)} onBlur={flush}
            placeholder={`Write ${knownAs(p)}'s report here, or use Draft the set for a first version in your voice. The notes, grades and history it draws on are in Evidence, on the right.`} />
          <footer>
            <LengthMeter m={m} setup={setup} />
            <div className="grow" />
            {!locked && <button className="btn ghost sm" onClick={props.onRedraft} title="Build a prompt to redraft this one report"><Icon name="spark" size={14} /> Redraft</button>}
            <button className="btn ghost sm" disabled={!text.trim()} onClick={async () => { await copyText(text.trim()); if (!locked) db.reports.update(r.id, { copied: true }); d.toast('Report copied'); }}>
              <Icon name="copy" size={14} /> Copy
            </button>
            {locked ? (
              <span className="pill"><Icon name="lock" size={11} /> Archived</span>
            ) : (
              <button className={`btn sm ${r.status === 'final' ? '' : 'primary'}`} disabled={!text.trim() || (r.status !== 'final' && blocking > 0)}
                title={blocking && r.status !== 'final' ? 'Resolve the red checks first' : ''} onClick={finalise}>
                {r.status === 'final' ? 'Reopen' : <>Mark final <kbd>⌘↵</kbd></>}
              </button>
            )}
          </footer>
        </div>
        <p className="muted small" style={{ marginTop: 10 }}>
          <kbd>Alt</kbd> <kbd>↓</kbd> next pupil · <kbd>Alt</kbd> <kbd>↑</kbd> previous{locked ? ' · archived, read-only' : ' · saved automatically'}
        </p>

        <div className="checks">
          <Checks issues={props.issues} report={{ ...r, text }} />
        </div>
      </div>
    </div>
  );
}

/** Two pupils who share a surname: are they brothers and sisters? Asked once, answered by hand. */
function SiblingAsk({ a, b }: { a: Pupil; b: Pupil }) {
  const d = useData();
  const where = [b.year && (/^\d+$/.test(b.year.trim()) ? `Year ${b.year.trim()}` : b.year), b.form, b.house].filter(Boolean).join(', ');
  return (
    <div className="callout spread" style={{ marginTop: 12 }}>
      <span><b>Possible sibling:</b> {fullName(b)}{where ? ` (${where})` : ''} shares {knownAs(a)}'s surname. Siblings' reports are written to read very differently.</span>
      <span className="row" style={{ flexWrap: 'nowrap' }}>
        <button className="btn sm" onClick={async () => { await setSiblings(a, b, true); d.toast(`${knownAs(a)} and ${knownAs(b)} recorded as siblings`); }}>Siblings</button>
        <button className="btn ghost sm" onClick={() => setSiblings(a, b, false)}>Not siblings</button>
      </span>
    </div>
  );
}

/** Everything a report is written from: last time's target, the academic picture, notes, and the cycle's settings. */
function Evidence(props: { report: Report; pupil: Pupil; cycle: Cycle; group: Group; setup: Rule; onPasteGrades: () => void; onSettings: () => void }) {
  const d = useData();
  const { report: r, pupil: p, cycle, group, setup } = props;
  const [note, setNote] = useState('');
  const locked = !!cycle.closed;
  const notes = notesFor(d, r, cycle).filter((n) => !locked || n.date <= cycleEnd(cycle));
  return (
    <fieldset className="lock stack" disabled={locked} style={{ gap: 14 }}>
      <div className="evidence">
        <h3>Notes this term</h3>
        {notes.length ? (
          <ul>{notes.map((n) => <li key={n.id}><time>{n.date.slice(5).split('-').reverse().join('/')}</time>{n.text}</li>)}</ul>
        ) : (
          <p className="muted small" style={{ margin: '6px 0' }}>Nothing recorded. One or two specific moments make all the difference to a draft.</p>
        )}
        <form className="row" style={{ flexWrap: 'nowrap' }} onSubmit={async (e) => {
          e.preventDefault();
          if (!note.trim()) return;
          await db.notes.add({ id: uid(), pupilId: p.id, date: today(), text: note.trim(), context: group.kind === 'subject' ? group.subject : group.kind === 'tutor' ? 'Tutor' : 'House' });
          setNote('');
        }}>
          <input type="text" className="grow" value={note} onChange={(e) => setNote(e.target.value)} placeholder={`Add a note about ${knownAs(p)}`} />
          <button className="btn sm" disabled={!note.trim()}>Add</button>
        </form>
      </div>

      <LastTarget report={r} cycle={cycle} />

      {group.kind !== 'subject' && <AcademicPicture pupil={p} cycle={cycle} report={r} onPaste={props.onPasteGrades} />}

      <div className="guide small spread">
        <span>
          <b>This cycle:</b> {ruleSummary(setup)}{setup.target === 'required' ? ', target required' : setup.target === 'off' ? ', no target needed' : ''}{setup.paragraphs ? ', paragraphs allowed' : ''}
          {setup.guidance.trim() && <span className="muted"> · {setup.guidance.trim()}</span>}
        </span>
        {!locked && <button className="btn ghost sm" onClick={props.onSettings}>Change</button>}
      </div>
    </fieldset>
  );
}

/** My reports this cycle on the pupil's brothers and sisters, to read beside this one. */
function Sibling({ report, pupil }: { report: Report; pupil: Pupil }) {
  const d = useData();
  const sibs = siblingsOf(pupil, d.pupils);
  const theirs = siblingReports(d, report);
  return (
    <>
      <p className="muted small" style={{ margin: 0 }}>
        Parents read siblings' reports side by side. Drafts give each sibling a different shape, and the checks flag shared wording, the same opening and the same overall shape.
      </p>
      {sibs.map((s) => {
        const rs = theirs.filter((x) => x.pupilId === s.id);
        return (
          <div key={s.id}>
            <div className="past-h spread">
              <b>{fullName(s)}</b>
              <button className="btn ghost sm" title="Undo: they are not siblings" onClick={() => setSiblings(pupil, s, false)}>Not siblings</button>
            </div>
            {rs.length ? rs.map((x) => (
              <div key={x.id}>
                <div className="muted small">{KIND_LABEL[x.kind]} report</div>
                <p className="past">{x.text}</p>
              </div>
            )) : <p className="muted small">No report on {knownAs(s)} this cycle yet. Whichever is written second is checked against the first.</p>}
          </div>
        );
      })}
    </>
  );
}

/** The count against the band every report must land in: within 10% of the hard limit. */
function LengthMeter({ m, setup }: { m: ReturnType<typeof measure>; setup: Rule }) {
  const unit = setup.unit === 'words' ? 'words' : setup.spaces ? 'chars' : 'chars, no spaces';
  const at = (n: number) => `${Math.min(100, (n / m.hard) * 100)}%`;
  const say = { empty: '', ok: 'within 10% of the hard limit', short: `${m.lo - m.n} short of 90% of the hard limit`, over: 'over the hard limit' }[m.state];
  return (
    <span className="row" style={{ gap: 8, flexWrap: 'nowrap' }}
      title={`Every report runs to ${m.lo}–${m.hard} ${m.unit}: within 10% of the hard limit${say ? `. This is ${say}` : ''}`}>
      <span className="lenbar" aria-hidden>
        <i className={`is-${m.state}`} style={{ width: at(m.n) }} />
        <b style={{ left: at(m.lo) }} />
      </span>
      <span className={`meter is-${m.state}`}>{m.n} / {m.lo}–{m.hard} {unit}{m.state === 'short' ? ` · ${m.lo - m.n} to go` : m.state === 'over' ? ` · ${m.n - m.hard} over` : ''}</span>
    </span>
  );
}

function Checks({ issues, report }: { issues: Issue[]; report: Pick<Report, 'text'> }) {
  if (!report.text.trim()) return <p className="muted small">Checks appear here as you write: length, names, pronouns, siblings, repeated phrases across the set, wording that reads as machine-written, and whether there is a target.</p>;
  if (!issues.length) return <div className="callout ok"><b>Nothing to flag.</b> Length, names, pronouns, repetition and wording all look sound.</div>;
  const order = { error: 0, warn: 1, info: 2 };
  const red = issues.filter((i) => i.level === 'error').length;
  return (
    <>
      <h3>Checks{red > 0 && <span className="muted small" style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 400 }}> · {red} red to resolve before marking final</span>}</h3>
      {[...issues].sort((a, b) => order[a.level] - order[b.level]).map((i) => (
        <div key={i.id} className={`issue ${i.level}`}>
          <i />
          <div>{i.msg}{i.detail && <pre>{i.detail}</pre>}</div>
        </div>
      ))}
    </>
  );
}

function GradeLine({ g, before }: { g: Record<string, string>; before?: Record<string, string> }) {
  const d = useData();
  const e = Object.entries(g).filter(([, v]) => v);
  const changes = new Map(gradeChanges(g, before ?? {}, d.scales).map((c) => [c.key, c]));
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
  const changes = new Map(gradeChanges(report.grades, before?.grades ?? {}, d.scales).map((c) => [c.key, c]));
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

function Phrases({ report, pupil, onInsert, locked = false }: { report: Report; pupil: Pupil; onInsert: () => void; locked?: boolean }) {
  const d = useData();
  const [q, setQ] = useState('');
  const bank = useMemo(() => phraseBank(myWriting(d, new Set([report.id]))), [d.reports, d.samples, d.pupilMap, report.id]); // eslint-disable-line
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = bank.filter((p) => words.every((w) => p.text.toLowerCase().includes(w))).slice(0, 40);
  return (
    <>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search sentences you have written before" />
      {!bank.length && <p className="muted">Your phrase bank fills itself from reports you have written, including old ones dropped into My voice.</p>}
      {hits.map((p) => (
        <button key={p.text} className="phrase" title={locked ? 'This report is archived with its cycle' : 'Add to the end of this report'} disabled={locked}
          onClick={async () => {
            const cur = (await db.reports.get(report.id))?.text ?? '';
            await db.reports.update(report.id, { text: `${cur.trimEnd()} ${personalise(p.text, pupil)}`.trim(), status: report.status === 'todo' ? 'draft' : report.status, updatedAt: Date.now() });
            onInsert();
          }}>
          {personalise(p.text, pupil)}
        </button>
      ))}
      {bank.length > 0 && !locked && <p className="muted small">Click a sentence to add it to the report. Reused sentences are flagged if they repeat across this set.</p>}
    </>
  );
}
