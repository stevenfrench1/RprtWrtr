import { useMemo, useState } from 'react';
import { db, today, uid } from '../db';
import { loadDemo } from '../lib/demo';
import { lastClosed, nextTerm } from '../lib/close';
import { looksPast, planSets, splitValues, termName, type SplitBy } from '../lib/setup';
import { cycleEnd, KIND_LABEL, KINDS, type Cycle, type Kind } from '../types';
import { Field, Icon, useData } from '../ui';
import { CycleDialog } from './Cycle';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Shown on the Write screen when there is nothing to write against yet. Writing needs a set and a
 * report cycle; pupils can arrive without either, so say which is missing and supply it here.
 * `picked` means the teacher chose the cycle on purpose, so a cycle of past reports is taken as meant.
 */
export function SetUp(props: { cycle?: Cycle; picked: boolean; onUseCycle: (id: string) => void }) {
  const d = useData();
  const now = today();
  const { cycle } = props;
  // A cycle holding only imported past reports is not the one to write this term's reports into.
  const past = cycle && !props.picked && looksPast(cycle, d.reports, now) ? cycle : undefined;
  const needSets = d.groups.length === 0;
  const needCycle = !cycle || !!past;
  const loose = useMemo(() => d.pupils.filter((p) => !d.groups.some((g) => g.pupilIds.includes(p.id))), [d.pupils, d.groups]);
  const forms = useMemo(() => splitValues(loose, 'form'), [loose]);
  const years = useMemo(() => splitValues(loose, 'year'), [loose]);

  const [by, setBy] = useState<SplitBy>('one');
  const [setName, setSetName] = useState('');
  const [kind, setKind] = useState<Kind>('subject');
  const [subject, setSubject] = useState('');
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  // After a cycle is closed, the next one is for the term after it.
  const archived = !cycle ? lastClosed(d.cycles) : undefined;
  const dialog = starting && <CycleDialog {...(archived ? nextTerm(cycleEnd(archived)) : { name: termName(now) })} onClose={() => setStarting(false)} />;

  if (!d.pupils.length)
    return (
      <div className="page">
        <div className="empty card">
          <h2>Nothing to write yet</h2>
          <p>Import a class list from iSAMS to begin{cycle ? '' : ', and start a report cycle: which of your English Teacher, Tutor and Houseparent reports you are writing and how long each should be'}. Or load the fictional demonstration set to look around.</p>
          <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
            <button className="btn primary" onClick={() => d.go('import')}>Import from iSAMS</button>
            {!cycle && <button className="btn" onClick={() => setStarting(true)}>Start a report cycle</button>}
            <button className="btn" onClick={async () => { await loadDemo(); d.toast('Demonstration set loaded; every pupil in it is fictional'); }}>Load the demonstration set</button>
          </div>
        </div>
        {dialog}
      </div>
    );

  const plan = needSets ? planSets(loose, by, setName) : [];
  const missing = [
    needSets && 'none of them is in a set yet',
    !cycle && (archived ? `the last cycle, ${archived.name}, is closed and archived` : 'there is no report cycle yet'),
    past && `the only cycle, ${past.name}, holds the past reports you imported`,
  ].filter(Boolean).join(', and ');
  const inSets = d.groups.length ? `, in ${plural(d.groups.length, 'set')} (${d.groups.map((g) => g.name).join(', ')})` : '';

  const makeSets = async () => {
    setBusy(true);
    await db.groups.bulkAdd(plan.map((s) => ({ id: uid(), name: s.name, kind, subject: kind === 'subject' ? subject.trim() : '', pupilIds: s.pupilIds })));
    setBusy(false);
    d.toast(plan.length === 1 ? `${plan[0].name} made, with ${plural(plan[0].pupilIds.length, 'pupil')}` : `${plan.length} sets made`);
  };

  const step = (done: boolean, title: string, body: React.ReactNode, first = false) => (
    <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap', ...(first ? {} : { borderTop: '1px solid var(--line)', paddingTop: 14 }) }}>
      <span className={`pill ${done ? 'ok' : ''}`} style={{ marginTop: 2 }}>{done ? <Icon name="check" size={12} /> : '·'}</span>
      <div className="grow stack" style={{ gap: 10 }}><h2>{title}</h2>{body}</div>
    </div>
  );

  return (
    <div className="page">
      <header>
        <h1>Before you start writing</h1>
        <p>
          {plural(d.pupils.length, 'pupil')} {d.pupils.length === 1 ? 'is' : 'are'} loaded on this device{inSets}. Reports are written
          one set at a time within a report cycle. {missing.charAt(0).toUpperCase() + missing.slice(1)}.
        </p>
      </header>

      <div className="card stack">
        {needSets
          ? step(false, `Put the pupils into ${by === 'one' ? 'a set' : 'sets'}`, (
            <>
              <p className="muted small">Pupils that come in with past reports, or from a list without a set column, are not in a set. You can rename sets and move pupils between them later under Pupils and sets.</p>
              <div className="grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                {(forms.length > 0 || years.length > 0) && (
                  <Field label="Sets">
                    <select value={by} onChange={(e) => setBy(e.target.value as SplitBy)}>
                      <option value="one">All {loose.length} in one set</option>
                      {forms.length > 0 && <option value="form">One set per form ({forms.join(', ')})</option>}
                      {years.length > 0 && <option value="year">One set per year group ({years.map((y) => `Year ${y}`).join(', ')})</option>}
                    </select>
                  </Field>
                )}
                {by === 'one' && (
                  <Field label="Set name"><input type="text" value={setName} onChange={(e) => setSetName(e.target.value)} placeholder="e.g. 10En1" /></Field>
                )}
                <Field label="Report type">
                  <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
                    {KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                  </select>
                </Field>
                {kind === 'subject' && (
                  <Field label="Subject"><input type="text" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. English" /></Field>
                )}
              </div>
              <div className="spread">
                <span className="muted small">{by !== 'one' && <>Makes {plural(plan.length, 'set')}: {plan.map((s) => `${s.name} (${s.pupilIds.length})`).join(', ')}.</>}</span>
                <button className={`btn ${needCycle ? '' : 'primary'}`} disabled={busy || !plan.every((s) => s.name)} onClick={makeSets}>
                  {plan.length === 1 ? 'Make the set' : `Make ${plan.length} sets`}
                </button>
              </div>
            </>
          ), true)
          : step(true, `Pupils are in ${plural(d.groups.length, 'set')}`, <p className="muted small">{d.groups.map((g) => g.name).join(', ')}</p>, true)}

        {needCycle
          ? step(false, "Start this term's report cycle", (
            <>
              <p className="muted small">
                {past
                  ? `${past.name} holds the past reports you imported, so new reports belong in a cycle of their own; the past ones stay beside each new report for reference.`
                  : archived
                    ? `Its reports stay beside each new one for reference. Choose which English Teacher, Tutor and Houseparent reports you are writing this time and how long each should be; "The same as ${archived.name}" starts from its settings.`
                  : 'A cycle is one round of reports. Choose which English Teacher, Tutor and Houseparent reports you are writing and how long each should be, starting from a template.'}
              </p>
              <div className="row">
                <button className="btn primary" onClick={() => setStarting(true)}>Start a report cycle</button>
                {past && <button className="btn ghost" onClick={() => props.onUseCycle(past.id)}>Write into {past.name} instead</button>}
              </div>
            </>
          ))
          : step(true, `Writing into ${cycle?.name}`, <p className="muted small">Change cycles at any time from the Write screen.</p>)}

        <p className="muted small" style={{ borderTop: '1px solid var(--line)', paddingTop: 14, margin: 0 }}>
          Notes do not need any of this: press <kbd>N</kbd> on any screen to add one now.
        </p>
      </div>
      {dialog}
    </div>
  );
}
