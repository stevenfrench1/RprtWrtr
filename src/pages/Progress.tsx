import type { ReactNode } from 'react';
import type { Sel } from '../App';
import { saveSettings } from '../db';
import { earlierReports, lastTargetFor } from '../lib/brief';
import { compareGrade, hasGrades, numberHeadings, sameSubject, scaleFor, subjectKey, targetOf, type Dir } from '../lib/progress';
import { cycleLabel, KIND_LABEL, VERDICT_LABEL, type Cycle, type GradeScale, type Group, type Pupil, type Report, type Verdict } from '../types';
import { byName, Change, Seg, useData, VerdictPill, type Data } from '../ui';
import { DescriptorsButton } from './Descriptors';

const short = (c: Cycle) => c.name.replace(/\s*\(demo\)/, '');
const lc = (k: string) => k.trim().toLowerCase();
const gradeOf = (r: Report | undefined, key: string) =>
  r ? (Object.entries(r.grades).find(([k]) => lc(k) === key)?.[1] ?? '').trim() : '';

/** Tell the app which way a numbered grade runs, so changes read as up or down. */
export function ScaleControl({ heading }: { heading: string }) {
  const d = useData();
  const id = lc(heading);
  const own = d.settings.gradeScales[id];
  const v = d.scales[id] ?? '';
  // Choosing what is already set by hand clears it, which returns the heading to the default.
  const set = (s: GradeScale | '') => {
    const next = { ...d.settings.gradeScales };
    if (s && s !== own) next[id] = s;
    else delete next[id];
    return saveSettings({ gradeScales: next });
  };
  return (
    <span className="row" style={{ gap: 8 }}>
      <Seg<GradeScale | ''> value={v} onChange={set}
        options={[['higher', 'Higher is better'], ['lower', 'Lower is better (1 is best)']]} />
      {!own && v && <span className="muted small">school default</span>}
    </span>
  );
}

/** The most recent earlier value of one grade in a strand, newest report first. */
const lastValue = (earlier: Report[], key: string) => {
  for (const r of earlier) {
    const v = gradeOf(r, key);
    if (v) return v;
  }
  return '';
};

export function ProgressPage({ sel, setSel }: { sel: Sel; setSel: (s: Sel) => void }) {
  const d = useData();
  // With every cycle closed, the last one is shown until the next starts.
  const cycle = d.cycleMap.get(sel.cycleId) ?? d.current ?? d.cycles[0];
  const group = d.groupMap.get(sel.groupId) ?? d.groups[0];

  if (!cycle || !group)
    return (
      <div className="page">
        <header><h1>Progress</h1></header>
        <div className="empty card">
          <h2>Nothing to compare yet</h2>
          <p>Progress is tracked from one report cycle to the next. Import a class list and the reports you wrote last time, and each new cycle is set beside them.</p>
          <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
            <button className="btn primary" onClick={() => d.go('import')}>Import from iSAMS</button>
          </div>
        </div>
      </div>
    );

  const open = (pupilId: string) => {
    setSel({ cycleId: cycle.id, groupId: group.id, pupilId });
    d.go('write');
  };
  const pupils = group.pupilIds.map((id) => d.pupilMap.get(id)).filter((p): p is Pupil => !!p).sort(byName);

  return (
    <div className="page" style={{ maxWidth: 'none' }}>
      <header>
        <div className="spread">
          <h1>Progress</h1>
          <div className="row">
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
              {d.cycles.map((c) => <option key={c.id} value={c.id}>{cycleLabel(c)}</option>)}
            </select>
          </div>
        </div>
        <p>
          {group.kind === 'subject'
            ? 'Grades over the last few cycles, whether last time\'s target was met, and the target each report sets this time. Click a pupil to write their report.'
            : 'This cycle\'s subject grades for each pupil, marked against that subject\'s last report, with your own target from last time. Click a pupil to write their report.'}
          {' '}1 to 5 grades mean what the school's descriptors say: 3 is sound with room for improvement, 4 needs work, 5 a real concern. <DescriptorsButton label="See the descriptors" />
        </p>
      </header>
      {!pupils.length ? (
        <div className="empty card"><h2>This set has no pupils</h2><p>Add them under Pupils and sets.</p></div>
      ) : group.kind === 'subject' ? (
        <SubjectProgress d={d} cycle={cycle} group={group} pupils={pupils} open={open} />
      ) : (
        <PastoralProgress d={d} cycle={cycle} group={group} pupils={pupils} open={open} />
      )}
    </div>
  );
}

interface Props { d: Data; cycle: Cycle; group: Group; pupils: Pupil[]; open: (pupilId: string) => void }

/** The report of mine for this set and cycle, or failing that any report in the same strand. */
function reportNow(d: Data, cycle: Cycle, group: Group, p: Pupil) {
  const here = d.reports.filter((r) => r.cycleId === cycle.id && r.pupilId === p.id && r.kind === group.kind);
  return (
    here.find((r) => r.mine && r.groupId === group.id) ??
    here.find((r) => r.mine && (group.kind !== 'subject' || sameSubject(r.subject, group.subject))) ??
    here.find((r) => group.kind !== 'subject' || sameSubject(r.subject, group.subject))
  );
}

function Targets({ d, cycle, group, p, now }: { d: Data; cycle: Cycle; group: Group; p: Pupil; now?: Report }) {
  const last = lastTargetFor(d, now ?? { pupilId: p.id, kind: group.kind, subject: group.subject }, cycle);
  if (!last?.target)
    return (
      <td className="tgt" title={last ? `No target found in the ${last.cycle} report; add it on the pupil's page in Write` : 'No earlier report'}>
        <span className="muted">–</span>
      </td>
    );
  return (
    <td className="tgt" title={last.target}>
      <div className="row" style={{ gap: 6, marginBottom: 2 }}>
        {last.review ? <VerdictPill verdict={last.review.verdict} /> : <span className="pill">No verdict yet</span>}
        <span className="muted small">{last.cycle}</span>
      </div>
      <div className="past">{last.target}</div>
      {last.review?.note && <div className="muted small">{last.review.note}</div>}
    </td>
  );
}

function ThisReport({ r }: { r?: Report }) {
  const status = r?.status ?? 'todo';
  const target = r?.text.trim() ? targetOf(r) : '';
  return (
    <td className="tgt" title={target}>
      <span className={`pill ${status === 'final' ? 'ok' : status === 'draft' ? 'warn' : ''}`}>
        {status === 'final' ? 'Final' : status === 'draft' ? 'In draft' : 'Not started'}
      </span>
      {target && <div className="past" style={{ marginTop: 2 }}>{target}</div>}
    </td>
  );
}

function Tally({ items }: { items: ReactNode[] }) {
  return items.length ? <div className="tally card" style={{ marginBottom: 14, padding: '12px 16px' }}>{items}</div> : null;
}

const countDirs = (dirs: Dir[]) => {
  const n = (x: Dir) => dirs.filter((y) => y === x).length;
  return [
    n('up') && `${n('up')} up`,
    n('same') && `${n('same')} unchanged`,
    n('down') && `${n('down')} down`,
    n('changed') && `${n('changed')} changed`,
  ].filter(Boolean).join(' · ');
};

function verdictTally(d: Data, cycle: Cycle, rows: { now?: Report; p: Pupil }[], group: Group) {
  const verdicts: (Verdict | '')[] = [];
  for (const { now, p } of rows) {
    const last = lastTargetFor(d, now ?? { pupilId: p.id, kind: group.kind, subject: group.subject }, cycle);
    if (last?.target) verdicts.push(last.review?.verdict ?? '');
  }
  if (!verdicts.length) return null;
  const parts = (Object.keys(VERDICT_LABEL) as Verdict[])
    .map((v) => [v, verdicts.filter((x) => x === v).length] as const)
    .filter(([, n]) => n)
    .map(([v, n]) => `${n} ${VERDICT_LABEL[v].toLowerCase()}`);
  const open = verdicts.filter((x) => !x).length;
  if (open) parts.push(`${open} without a verdict`);
  return <span key="targets"><b>Last time's targets:</b> {parts.join(' · ')}</span>;
}

function ScaleNotice({ headings }: { headings: string[] }) {
  if (!headings.length) return null;
  return (
    <div className="callout warn stack" style={{ marginBottom: 14, gap: 8 }}>
      <span>
        {headings.length === 1 ? <b>{headings[0]}</b> : <b>{headings.slice(0, -1).join(', ')} and {headings[headings.length - 1]}</b>} {headings.length === 1 ? 'uses' : 'use'} numbers outside the school's 1 to 5 scale, so the app cannot tell which way {headings.length === 1 ? 'it runs' : 'they run'}.
        {' '}Say which way so that changes are marked up or down, and drafts read the grade the right way round. Until then a change is marked •.
      </span>
      {headings.map((h) => (
        <div key={h} className="row"><span style={{ minWidth: 110, fontWeight: 600 }}>{h}</span><ScaleControl heading={h} /></div>
      ))}
    </div>
  );
}

function SubjectProgress({ d, cycle, group, pupils, open }: Props) {
  const rows = pupils.map((p) => {
    const now = reportNow(d, cycle, group, p);
    const earlier = earlierReports(d, now ?? { pupilId: p.id, kind: group.kind, subject: group.subject }, cycle);
    const byCycle = new Map<string, Report>();
    for (const r of earlier) if (!byCycle.has(r.cycleId)) byCycle.set(r.cycleId, r);
    return { p, now, earlier, byCycle };
  });
  const past = [...new Set(rows.flatMap((r) => [...r.byCycle.keys()]))]
    .map((id) => d.cycleMap.get(id))
    .filter((c): c is Cycle => !!c)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-3);
  const cols = [...past, cycle];
  const keys = new Map<string, string>();
  for (const { now, byCycle } of rows)
    for (const r of [now, ...past.map((c) => byCycle.get(c.id))])
      for (const [k, v] of Object.entries(r?.grades ?? {})) if (v?.trim() && !keys.has(lc(k))) keys.set(lc(k), k.trim());

  const change = (row: (typeof rows)[number], key: string): { dir: Dir; before: string } | null => {
    const v = gradeOf(row.now, key);
    const before = lastValue(row.earlier, key);
    return v && before ? { dir: compareGrade(v, before, scaleFor(d.scales, key)), before } : null;
  };
  const unset = numberHeadings(rows.flatMap((r) => [r.now, ...r.earlier]).filter((r): r is Report => !!r))
    .filter((h) => keys.has(lc(h)) && !scaleFor(d.scales, h));
  const tally = [
    ...[...keys].map(([key, name]) => {
      const dirs = rows.map((r) => change(r, key)?.dir).filter((x): x is Dir => !!x);
      return dirs.length ? <span key={key}><b>{name}</b> since last time: {countDirs(dirs)}</span> : null;
    }).filter(Boolean),
    verdictTally(d, cycle, rows, group),
  ].filter(Boolean) as ReactNode[];

  return (
    <>
      <ScaleNotice headings={unset} />
      <Tally items={tally} />
      {!past.length && (
        <div className="callout" style={{ marginBottom: 14 }}>
          No earlier {group.subject || KIND_LABEL[group.kind]} reports are on record for this set before {short(cycle)}. Import last cycle's reports from iSAMS, or drop in the Word or PDF files, and they appear here as columns.
        </div>
      )}
      <div className="tablewrap">
        <table className="ptable">
          <thead>
            {keys.size > 0 && (
              <tr>
                <th rowSpan={2}>Pupil</th>
                {[...keys.values()].map((name) => <th key={name} className="grp first" colSpan={cols.length}>{name}</th>)}
                <th rowSpan={2} className="first">Last time's target</th>
                <th rowSpan={2}>This report</th>
              </tr>
            )}
            {keys.size > 0 ? (
              <tr>{[...keys.keys()].flatMap((key) => cols.map((c, i) => <th key={`${key}|${c.id}`} className={`cyc ${i === 0 ? 'first' : ''}`}>{c.id === cycle.id ? 'Now' : short(c)}</th>))}</tr>
            ) : (
              <tr><th>Pupil</th><th>Last time's target</th><th>This report</th></tr>
            )}
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.p.id} className="click" onClick={() => open(row.p.id)}>
                <td><b style={{ fontWeight: 600 }}>{row.p.surname}</b>, {row.p.preferred || row.p.forename}</td>
                {[...keys.keys()].flatMap((key) =>
                  cols.map((c, i) => {
                    const isNow = c.id === cycle.id;
                    const v = gradeOf(isNow ? row.now : row.byCycle.get(c.id), key);
                    const ch = isNow ? change(row, key) : null;
                    return (
                      <td key={`${key}|${c.id}`} className={`g ${isNow ? 'now' : ''} ${i === 0 ? 'first' : ''}`}>
                        {v || <span className="muted">–</span>}
                        {ch && <Change dir={ch.dir} before={ch.before} />}
                      </td>
                    );
                  }),
                )}
                <Targets d={d} cycle={cycle} group={group} p={row.p} now={row.now} />
                <ThisReport r={row.now} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small" style={{ marginTop: 10 }}>
        <span className="chg up">▲</span> up, <span className="chg down">▼</span> down, <span className="chg same">=</span> unchanged since the pupil's last report; <span className="chg changed">•</span> changed where the app cannot tell which way is better. Record whether a target was met on the pupil's page in Write.
      </p>
    </>
  );
}

function PastoralProgress({ d, cycle, group, pupils, open }: Props) {
  const subjects = new Map<string, string>();
  const rows = pupils.map((p) => {
    const now = reportNow(d, cycle, group, p);
    const bySubject = new Map<string, Report>();
    for (const r of d.reports
      .filter((x) => x.pupilId === p.id && x.cycleId === cycle.id && x.kind === 'subject' && (hasGrades(x) || x.text.trim()))
      .sort((a, b) => Number(b.mine) - Number(a.mine))) {
      const id = subjectKey(r.subject);
      if (!id || bySubject.has(id)) continue;
      bySubject.set(id, r);
      if (!subjects.has(id)) subjects.set(id, r.subject);
    }
    const cells = new Map(
      [...bySubject].map(([id, r]) => {
        const earlier = earlierReports(d, r, cycle);
        const grades = Object.entries(r.grades)
          .filter(([, v]) => v?.trim())
          .map(([k, v]) => {
            const before = lastValue(earlier, lc(k));
            return { k: k.trim(), v: v.trim(), before, dir: before ? compareGrade(v, before, scaleFor(d.scales, k)) : undefined };
          });
        return [id, grades] as const;
      }),
    );
    const dirs = [...cells.values()].flat().map((g) => g.dir);
    return { p, now, cells, up: dirs.filter((x) => x === 'up').length, down: dirs.filter((x) => x === 'down').length };
  });
  const cols = [...subjects].sort((a, b) => a[1].localeCompare(b[1]));
  const all = rows.flatMap((r) => [...r.cells.values()].flat());
  const unset = numberHeadings(
    d.reports.filter((x) => x.kind === 'subject' && x.cycleId === cycle.id && group.pupilIds.includes(x.pupilId)),
  ).filter((h) => !scaleFor(d.scales, h));
  const changed = all.filter((g) => g.dir && g.dir !== 'same');
  const tally = [
    changed.length > 0 && (
      <span key="g"><b>Subject grades</b> since each subject's last report: {countDirs(all.map((g) => g.dir).filter((x): x is Dir => !!x))}</span>
    ),
    verdictTally(d, cycle, rows, group),
  ].filter(Boolean) as ReactNode[];

  return (
    <>
      <ScaleNotice headings={unset} />
      <Tally items={tally} />
      {!cols.length && (
        <div className="callout" style={{ marginBottom: 14 }}>
          No subject grades or reports are on record for {short(cycle)} yet. Import this cycle's subject reports or grades from iSAMS and each subject appears here as a column, marked against its last report.
        </div>
      )}
      <div className="tablewrap">
        <table className="ptable">
          <thead>
            <tr>
              <th>Pupil</th>
              {cols.length > 0 && <th title="Grades up since each subject's last report"><span className="chg up">▲</span></th>}
              {cols.length > 0 && <th title="Grades down since each subject's last report"><span className="chg down">▼</span></th>}
              {cols.map(([id, name]) => <th key={id} className="first" style={{ textAlign: 'center', textTransform: 'none', letterSpacing: 0 }}>{name}</th>)}
              <th className="first">Last time's target</th>
              <th>This report</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.p.id} className="click" onClick={() => open(row.p.id)}>
                <td><b style={{ fontWeight: 600 }}>{row.p.surname}</b>, {row.p.preferred || row.p.forename}</td>
                {cols.length > 0 && <td className="g">{row.up || <span className="muted">–</span>}</td>}
                {cols.length > 0 && <td className="g">{row.down || <span className="muted">–</span>}</td>}
                {cols.map(([id]) => {
                  const gs = row.cells.get(id);
                  return (
                    <td key={id} className="g first">
                      {gs?.length
                        ? gs.map((g, i) => (
                            <span key={g.k} title={`${g.k} ${g.v}${g.before ? `, last time ${g.before}` : ''}`}>
                              {i > 0 && <span className="muted"> · </span>}{g.v}{g.dir && g.dir !== 'same' && <Change dir={g.dir} before={g.before} />}
                            </span>
                          ))
                        : <span className="muted">–</span>}
                    </td>
                  );
                })}
                <Targets d={d} cycle={cycle} group={group} p={row.p} now={row.now} />
                <ThisReport r={row.now} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small" style={{ marginTop: 10 }}>
        Each subject cell shows this cycle's grades in the order the school gives them (hover for the headings and last time's grades), marked <span className="chg up">▲</span> up or <span className="chg down">▼</span> down against that subject's last report; <span className="chg changed">•</span> means changed where the app cannot tell which way is better. Unmarked grades are unchanged or new.
      </p>
    </>
  );
}
