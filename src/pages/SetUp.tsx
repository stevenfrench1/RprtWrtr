import { useMemo, useState } from 'react';
import { db, newCycle, today, uid } from '../db';
import { loadDemo } from '../lib/demo';
import { guessDate } from '../lib/isams';
import { looksPast, planSets, splitValues, termName, type SplitBy } from '../lib/setup';
import { DEFAULT_LIMITS, KIND_LABEL, type Kind } from '../types';
import { Field, Icon, useData } from '../ui';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Shown on the Write screen when there is nothing to write against yet. Writing needs a set and a
 * report cycle; pupils can arrive without either, so say which is missing and supply it here.
 */
export function SetUp() {
  const d = useData();
  const now = today();
  const needSets = d.groups.length === 0;
  const needCycle = d.cycles.length === 0;
  const loose = useMemo(() => d.pupils.filter((p) => !d.groups.some((g) => g.pupilIds.includes(p.id))), [d.pupils, d.groups]);
  const forms = useMemo(() => splitValues(loose, 'form'), [loose]);
  const years = useMemo(() => splitValues(loose, 'year'), [loose]);

  const [by, setBy] = useState<SplitBy>('one');
  const [setName, setSetName] = useState('');
  const [kind, setKind] = useState<Kind>('subject');
  const [subject, setSubject] = useState('');
  // Past reports come with their own cycle; this term's reports belong in a new one.
  const [cycleChoice, setCycleChoice] = useState(() => (d.current && !looksPast(d.current, d.reports, now) ? d.current.id : '@new'));
  const [cycleName, setCycleName] = useState(() => termName(now));
  const [due, setDue] = useState(() => { const g = guessDate(termName(now), now); return g < now ? now : g; });
  const [tplId, setTplId] = useState('');
  const [busy, setBusy] = useState(false);

  if (!d.pupils.length)
    return (
      <div className="page">
        <div className="empty card">
          <h2>Nothing to write yet</h2>
          <p>Import a class list from iSAMS to begin, or load the fictional demonstration set to look around.</p>
          <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
            <button className="btn primary" onClick={() => d.go('import')}>Import from iSAMS</button>
            <button className="btn" onClick={async () => { await loadDemo(); d.toast('Demonstration set loaded; every pupil in it is fictional'); }}>Load the demonstration set</button>
          </div>
        </div>
      </div>
    );

  const plan = needSets ? planSets(loose, by, setName) : [];
  const ready = !busy && (!needSets || plan.every((s) => s.name)) && (cycleChoice !== '@new' || !!cycleName.trim());
  const missing = needSets && needCycle ? 'neither is set up yet' : needSets ? 'none of them is in a set yet' : 'there is no report cycle yet';
  const inSets = d.groups.length ? `, in ${plural(d.groups.length, 'set')} (${d.groups.map((g) => g.name).join(', ')})` : '';

  const start = async () => {
    setBusy(true);
    const limits = d.settings.templates.find((t) => t.id === tplId)?.limits ?? DEFAULT_LIMITS;
    await db.transaction('rw', db.groups, db.cycles, async () => {
      if (needSets)
        await db.groups.bulkAdd(plan.map((s) => ({ id: uid(), name: s.name, kind, subject: kind === 'subject' ? subject.trim() : '', pupilIds: s.pupilIds })));
      let id = cycleChoice;
      if (cycleChoice === '@new') {
        const c = newCycle(cycleName.trim(), due || now, true, limits);
        await db.cycles.add(c);
        id = c.id;
      }
      const all = await db.cycles.toArray();
      await db.cycles.bulkPut(all.map((c) => ({ ...c, current: c.id === id })));
    });
    d.toast('Ready to write');
  };

  return (
    <div className="page">
      <header>
        <h1>Before you start writing</h1>
        <p>
          {plural(d.pupils.length, 'pupil')} {d.pupils.length === 1 ? 'is' : 'are'} loaded on this device{inSets}. Reports are written
          one set at a time within a report cycle, and {missing}. Fill in the details below and you can start.
        </p>
      </header>

      <div className="card stack">
        {needSets && (
          <>
            <div>
              <h2>Put the pupils into {by === 'one' ? 'a set' : 'sets'}</h2>
              <p className="muted small">Pupils that come in with past reports, or from a list without a set column, are not in a set. You can rename sets and move pupils between them later under Pupils and sets.</p>
            </div>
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
                <Field label="Set name"><input type="text" value={setName} onChange={(e) => setSetName(e.target.value)} placeholder="e.g. 10Hi1" autoFocus /></Field>
              )}
              <Field label="Report type">
                <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
                  {(Object.keys(KIND_LABEL) as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                </select>
              </Field>
              {kind === 'subject' && (
                <Field label="Subject"><input type="text" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. History" /></Field>
              )}
            </div>
            {by !== 'one' && <p className="muted small">Makes {plural(plan.length, 'set')}: {plan.map((s) => `${s.name} (${s.pupilIds.length})`).join(', ')}.</p>}
          </>
        )}

        {(needSets || needCycle) && (
          <div className="stack" style={needSets ? { borderTop: '1px solid var(--line)', paddingTop: 14 } : undefined}>
            <div>
              <h2>{needCycle ? "Start this term's report cycle" : 'Which report cycle are you writing?'}</h2>
              <p className="muted small">A cycle is one round of reports, with its own length limits. Earlier cycles keep past reports for reference. Limits can be changed at any time under Settings.</p>
            </div>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
              {!needCycle && (
                <Field label="Write into">
                  <select value={cycleChoice} onChange={(e) => setCycleChoice(e.target.value)}>
                    {d.cycles.map((c) => <option key={c.id} value={c.id}>{c.name}{looksPast(c, d.reports, now) ? ' (past reports)' : ''}</option>)}
                    <option value="@new">A new cycle…</option>
                  </select>
                </Field>
              )}
              {cycleChoice === '@new' && (
                <>
                  <Field label="Cycle name"><input type="text" value={cycleName} onChange={(e) => setCycleName(e.target.value)} /></Field>
                  <Field label="Due"><input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
                  <Field label="Length limits">
                    <select value={tplId} onChange={(e) => setTplId(e.target.value)}>
                      <option value="">Standard</option>
                      {d.settings.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                  </Field>
                </>
              )}
            </div>
          </div>
        )}

        <div className="spread" style={{ borderTop: '1px solid var(--line)', paddingTop: 14 }}>
          <span className="muted small">Notes do not need any of this: press <kbd>N</kbd> on any screen to add one now.</span>
          <button className="btn primary" disabled={!ready} onClick={start}>Start writing <Icon name="arrow" size={13} /></button>
        </div>
      </div>
    </div>
  );
}
