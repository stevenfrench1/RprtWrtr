import { useMemo, useState } from 'react';
import { andList, cycleFiles, fileLabel } from '../lib/templates';
import type { Sel } from '../App';
import { closeSummary, lastClosed, nextTerm, termNotes } from '../lib/close';
import { nextStep, roundSteps, type RoundStep } from '../lib/thisRound';
import { loadDemo } from '../lib/demo';
import { cycleEnd, KIND_LABEL, KINDS, rules, ruleSummary, type Cycle } from '../types';
import { Icon, useData } from '../ui';
import { closing } from './Template';
import { closedOn, CloseCycleDialog, confirmReopen, CycleDialog } from './Cycle';

export function Home({ setSel }: { setSel: (s: Sel) => void }) {
  const d = useData();
  const c = d.current;
  const [dialog, setDialog] = useState<{ cycle?: Cycle; next?: boolean } | null>(null);
  // Held here rather than read from the current cycle, which it stops being the moment it closes.
  const [shutting, setShutting] = useState<Cycle | null>(null);
  const R = rules(c?.limits);
  // With the last cycle closed and no new one started, Home says so and offers the next.
  const archived = !c ? lastClosed(d.cycles) : undefined;
  const sum = useMemo(() => (c ? closeSummary(c, d.groups, d.reports, d.templates) : null), [c, d.groups, d.reports, d.templates]);
  const allFinal = !!sum && sum.final > 0 && sum.open === 0;
  const term = termNotes(d.notes, d.cycles);
  const hour = new Date().getHours();
  const name = d.settings.voice.teacherName.split(' ')[0];
  const hello = `Good ${hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}${name ? `, ${name}` : ''}`;
  const days = d.settings.lastBackup ? Math.floor((Date.now() - Date.parse(d.settings.lastBackup)) / 864e5) : -1;
  const mineFinal = d.reports.filter((r) => r.mine && r.status === 'final' && r.text.trim()).length + d.samples.filter((s) => s.role !== 'notes').length;
  const voiceSet = !!(d.settings.voice.opening || d.settings.voice.favourites || d.settings.voice.banned || d.settings.voice.extra);

  // Pupils can arrive without a set (with past reports, say); writing needs one, so that counts as not done.
  const loose = d.pupils.length > 0 && !d.groups.length;
  const steps: [boolean, string, string, string][] = [
    loose
      ? [false, 'Put your pupils into sets', `${d.pupils.length} pupils are loaded but none is in a set yet. Reports are written set by set.`, 'write']
      : [d.pupils.length > 0, 'Import your class lists', 'Download your sets from iSAMS as CSV or Excel and drop the file in.', 'import'],
    [mineFinal >= 5, 'Drop in reports you have written before', 'Word, PDF or text files, any layout. The app reads your style from them and writes every draft that way; nothing to fill in.', 'voice'],
    [voiceSet, 'Describe your voice', 'Five minutes on how you open, how you close and what you would never write.', 'voice'],
    [d.cycles.length > 0, 'Start this report cycle', 'Choose which English Teacher, Tutor and Houseparent reports you are writing, and set the hard limit for each from a template; every report runs to within 10% of it.', '@cycle'],
  ];
  const todo = steps.filter((s) => !s[0]);
  const round = useMemo(
    () => (c && !c.closed && d.groups.length ? roundSteps({ cycle: c, cycles: d.cycles, groups: d.groups, pupils: d.pupils, reports: d.reports, notes: d.notes, templates: d.templates }) : []),
    [c, d.cycles, d.groups, d.pupils, d.reports, d.notes, d.templates],
  );
  const next = nextStep(round);
  const follow = (s: RoundStep) => {
    if (s.route === 'write' && s.groupId && c) {
      const g = d.groups.find((x) => x.id === s.groupId);
      if (g) setSel({ cycleId: c.id, groupId: g.id, pupilId: '', kind: g.kind });
    }
    d.go(s.route);
  };

  return (
    <div className="page">
      <header>
        <h1>{hello}</h1>
        <p>
          {c ? <>Current cycle: <b>{c.name}</b>{c.date && <>, due {new Date(c.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}</>}.</>
            : archived ? <><b>{archived.name}</b> is closed and archived. Start the next cycle when you are ready to write again.</>
            : 'Reports that sound like you, with the drudgery taken out.'}
        </p>
        {c && (
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn sm" onClick={() => setDialog({ cycle: c })}><Icon name="cog" size={13} /> Cycle settings</button>
            <button className="btn sm" onClick={() => setDialog({})}><Icon name="plus" size={13} /> Start a new cycle</button>
            <button className="btn sm" onClick={() => setShutting(c)}><Icon name="lock" size={13} /> Close and archive cycle</button>
          </div>
        )}
      </header>

      {allFinal && (
        <div className="callout ok spread" style={{ marginBottom: 22 }}>
          <span><b>Every report in {c!.name} is final</b> ({sum!.final} in all). When the last of them is in iSAMS, close the cycle to archive it and start the next.</span>
          <button className="btn primary sm" onClick={() => setShutting(c!)}><Icon name="lock" size={13} /> Close and archive</button>
        </div>
      )}

      {archived && (
        <div className="card stack" style={{ marginBottom: 22 }}>
          <div className="spread">
            <h2>Ready for the next cycle</h2>
            <span className="pill">{closedOn(archived)}</span>
          </div>
          <p className="muted small" style={{ margin: 0 }}>
            The reports in {archived.name} are kept read-only as the history the next cycle draws on: previous reports and targets beside each draft, and grade changes on the Progress page.
            Notes you add from now on go towards the next cycle.
          </p>
          <div className="row">
            <button className="btn primary sm" onClick={() => setDialog({ next: true })}><Icon name="plus" size={13} /> Start the next cycle</button>
            <button className="btn sm" onClick={() => confirmReopen(archived, d.cycles, d.toast)}>Reopen {archived.name}</button>
          </div>
        </div>
      )}

      {round.length > 0 && (
        <div className="card stack round" style={{ marginBottom: 22 }}>
          <div className="spread">
            <h2>This round</h2>
            <span className="muted small">{next ? <>Next: <b>{next.action.toLowerCase()}</b></> : 'Everything done'}</span>
          </div>
          <ol className="roundsteps">
            {round.map((s) => (
              <li key={s.id} className={s.done ? 'done' : s === next ? 'next' : ''}>
                <span className="tick">{s.done ? <Icon name="check" size={12} /> : null}</span>
                <div className="grow">
                  <b>{s.title}</b>{s.optional && <span className="muted small"> (optional)</span>}
                  <div className="muted small">{s.detail}</div>
                </div>
                {!s.done && <button className={`btn sm ${s === next ? 'primary' : 'ghost'}`} onClick={() => follow(s)}>{s.action}</button>}
              </li>
            ))}
          </ol>
        </div>
      )}

      {todo.length > 0 && (
        <div className="card stack" style={{ marginBottom: 22 }}>
          <div className="spread">
            <h2>Getting started</h2>
            {!d.pupils.length && <button className="btn sm" onClick={async () => { await loadDemo(); d.toast('Demonstration set loaded; every pupil in it is fictional'); }}>Load a fictional demonstration set</button>}
          </div>
          {steps.map(([ok, title, why, route]) => (
            <div key={title} className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
              <span className={`pill ${ok ? 'ok' : ''}`} style={{ marginTop: 2 }}>{ok ? <Icon name="check" size={12} /> : '·'}</span>
              <div className="grow"><b style={{ fontWeight: 600 }}>{title}</b><div className="muted small">{why}</div></div>
              {!ok && <button className="btn sm" onClick={() => (route === '@cycle' ? setDialog({}) : d.go(route))}>{route === '@cycle' ? 'Start' : 'Open'}</button>}
            </div>
          ))}
        </div>
      )}

      {c && d.groups.length > 0 && KINDS.map((k) => {
        const sets = d.groups.filter((g) => g.kind === k);
        if (!sets.length) return null;
        if (!R[k].on) return (
          <p key={k} className="muted small" style={{ margin: '0 0 18px' }}>
            {KIND_LABEL[k]} reports are not part of this cycle. <button className="btn ghost sm" onClick={() => setDialog({ cycle: c })}>Change</button>
          </p>
        );
        return (
          <section key={k} style={{ marginBottom: 22 }}>
            <div className="row" style={{ marginBottom: 10, gap: 12 }}>
              <h3>{KIND_LABEL[k]} reports</h3>
              <span className="muted small">{ruleSummary(R[k])}{R[k].target === 'required' ? ' · target required' : R[k].target === 'off' ? ' · no target' : ''}{R[k].paragraphs ? ' · paragraphs' : ''}</span>
            </div>
            <div className="grid">
              {sets.map((g) => {
                const rs = d.reports.filter((r) => r.cycleId === c.id && r.groupId === g.id && r.mine);
                const total = g.pupilIds.length;
                const fin = rs.filter((r) => r.status === 'final').length;
                const dr = rs.filter((r) => r.status === 'draft').length;
                const tpls = cycleFiles(d.templates, c.id).filter((t) => t.sheets.some((s) => s.groupId === g.id));
                const tpl = tpls[0];
                const shut = tpl ? closing(tpl.info.end) : null;
                return (
                  <div key={g.id} className="card stack">
                    <div className="spread">
                      <h2>{g.name}</h2>
                      {g.subject && <span className="pill">{g.subject}</span>}
                    </div>
                    {tpl && (
                      <div className="spread">
                        <span className="small muted">{tpls.length > 1 ? `One file per year group: ${andList(tpls.map(fileLabel))}` : 'From the iSAMS template'}{shut?.text ? <> · <span className={shut.level ? `pill ${shut.level}` : ''}>{shut.text}</span></> : null}</span>
                        <button className="btn ghost sm" onClick={() => d.go('export')}><Icon name="up" size={13} /> iSAMS file</button>
                      </div>
                    )}
                    <div className="bar"><i style={{ width: `${(fin / Math.max(total, 1)) * 100}%` }} /><i className="d" style={{ width: `${(dr / Math.max(total, 1)) * 100}%` }} /></div>
                    <div className="spread">
                      <span className="muted small">{fin} final · {dr} in draft · {Math.max(total - fin - dr, 0)} to start</span>
                      <button className="btn sm primary" onClick={() => { setSel({ cycleId: c.id, groupId: g.id, pupilId: '', kind: k }); d.go('write'); }}>
                        {fin === total && total ? 'Review' : fin + dr ? 'Continue' : 'Start'} <Icon name="arrow" size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}

      {d.pupils.length > 0 && (
        <div className="grid mt">
          <div className="card stack">
            <h2>Notes this term</h2>
            <p className="muted small">{term.length} recorded across {new Set(term.map((n) => n.pupilId)).size} of {d.pupils.length} pupils{term.length < d.notes.length ? `, since ${lastClosed(d.cycles)!.name} closed` : ''}. Press <kbd>N</kbd> anywhere to add one.</p>
            <div><button className="btn sm" onClick={() => d.quickNote()}><Icon name="plus" size={13} /> Quick note</button></div>
          </div>
          <div className="card stack">
            <h2>Backup</h2>
            <p className={`small ${days < 0 || days > 14 ? '' : 'muted'}`}>
              {days < 0 ? 'No backup yet. Your work lives only in this browser; clearing browser data would remove it.' : days === 0 ? 'Backed up today.' : `Last backed up ${days} day${days === 1 ? '' : 's'} ago.`}
            </p>
            <div><button className="btn sm" onClick={() => d.go('settings')}>Make an encrypted backup</button></div>
          </div>
        </div>
      )}
      {dialog && (
        <CycleDialog cycle={dialog.cycle} {...(dialog.next && archived ? nextTerm(cycleEnd(archived)) : {})} onClose={() => setDialog(null)} />
      )}
      {shutting && <CloseCycleDialog cycle={shutting} onClose={() => setShutting(null)} />}
    </div>
  );
}
