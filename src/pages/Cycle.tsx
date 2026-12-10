import { useMemo, useRef, useState } from 'react';
import { closeCycle, db, newCycle, reopenCycle, saveSettings, setCurrentCycle, today, uid } from '../db';
import { closeSummary, nextTerm } from '../lib/close';
import { andList } from '../lib/templates';
import { cycleEnd, DEFAULT_LIMITS, KIND_LABEL, KINDS, rule, rules, ruleSummary, sameRules, type Cycle, type Kind, type Limit, type Rule } from '../types';
import { Commit, Dialog, Field, Icon, useData } from '../ui';

type Rules = Record<Kind, Rule>;

/** A change to one report type's settings, worked out against its latest settings when it is applied. */
export type RulePatch = Partial<Limit> | ((r: Rule) => Partial<Limit>);
export const applyPatch = (r: Rule, p: RulePatch): Rule => rule({ ...r, ...(typeof p === 'function' ? p(r) : p) });

/**
 * The settings for English Teacher, Tutor and Houseparent reports side by side, one column each.
 * Numbers and text commit when you leave the box, so the minimum, maximum and hard maximum are only
 * reconciled (minimum ≤ maximum ≤ hard maximum) once you have finished typing.
 */
export function RuleTable(props: { value: Partial<Record<Kind, Limit>>; onPatch: (k: Kind, p: RulePatch) => void; focus?: Kind }) {
  const R = rules(props.value);
  const set = props.onPatch;
  const n = (v: string) => (v.trim() === '' ? 0 : Math.max(0, Math.round(Number(v) || 0)));
  const row = (label: string, hint: string, cell: (k: Kind, r: Rule) => React.ReactNode) => (
    <tr>
      <th scope="row">{label}{hint && <span className="hint">{hint}</span>}</th>
      {KINDS.map((k) => <td key={k} className={`${R[k].on ? '' : 'off'} ${props.focus === k ? 'focus' : ''}`}>{cell(k, R[k])}</td>)}
    </tr>
  );
  const unit = (r: Rule) => (r.unit === 'chars' ? 'characters' : 'words');

  return (
    <div className="tablewrap rulewrap">
      <table className="rules">
        <thead>
          <tr>
            <th />
            {KINDS.map((k) => <th key={k} className={props.focus === k ? 'focus' : ''}>{KIND_LABEL[k]}</th>)}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Written this cycle</th>
            {KINDS.map((k) => (
              <td key={k} className={props.focus === k ? 'focus' : ''}>
                <label className="check"><input type="checkbox" checked={R[k].on} onChange={(e) => set(k, { on: e.target.checked })} /> {R[k].on ? 'Yes' : 'Not this time'}</label>
              </td>
            ))}
          </tr>
          {row('Count in', '', (k, r) => (
            <select value={r.unit} disabled={!r.on} aria-label={`${KIND_LABEL[k]}: count in`} onChange={(e) => set(k, { unit: e.target.value as Rule['unit'] })}>
              <option value="chars">Characters</option>
              <option value="words">Words</option>
            </select>
          ))}
          {row('Spaces count', 'towards characters', (k, r) => (
            <label className="check">
              <input type="checkbox" disabled={!r.on || r.unit === 'words'} checked={r.unit === 'chars' && r.spaces} onChange={(e) => set(k, { spaces: e.target.checked })} />
              {r.unit === 'words' ? <span className="muted">n/a</span> : r.spaces ? 'Yes' : 'No'}
            </label>
          ))}
          {row('Minimum', 'amber below; 0 for none', (k, r) => (
            <span className="num"><Commit type="number" min={0} disabled={!r.on} aria-label={`${KIND_LABEL[k]}: minimum`} value={String(r.min)} onCommit={(v) => set(k, { min: n(v) })} /> <span className="muted small">{unit(r)}</span></span>
          ))}
          {row('Maximum', 'amber above', (k, r) => (
            <span className="num"><Commit type="number" min={1} disabled={!r.on} aria-label={`${KIND_LABEL[k]}: maximum`} value={String(r.max)} onCommit={(v) => set(k, { max: Math.max(1, n(v)) })} /> <span className="muted small">{unit(r)}</span></span>
          ))}
          {row('Hard maximum', 'what iSAMS takes; red above', (k, r) => (
            <span className="num"><Commit type="number" min={1} disabled={!r.on} aria-label={`${KIND_LABEL[k]}: hard maximum`} value={String(r.hard)}
              onCommit={(v) => { const h = Math.max(1, n(v)); set(k, (cur) => (h < cur.max ? { hard: h, max: h } : { hard: h })); }} /> <span className="muted small">{unit(r)}</span></span>
          ))}
          {row('Target or next step', 'if missing', (k, r) => (
            <select value={r.target} disabled={!r.on} aria-label={`${KIND_LABEL[k]}: target`} onChange={(e) => set(k, { target: e.target.value as Rule['target'] })}>
              <option value="required">Required (red)</option>
              <option value="warn">Expected (amber)</option>
              <option value="off">Not needed</option>
            </select>
          ))}
          {row('Paragraphs', '', (k, r) => (
            <select value={r.paragraphs ? 'yes' : 'no'} disabled={!r.on} aria-label={`${KIND_LABEL[k]}: paragraphs`} onChange={(e) => set(k, { paragraphs: e.target.value === 'yes' })}>
              <option value="no">One paragraph</option>
              <option value="yes">Paragraphs allowed</option>
            </select>
          ))}
          {row('Grades on each report', 'comma-separated', (k, r) => (
            <Commit disabled={!r.on} aria-label={`${KIND_LABEL[k]}: grades`} value={r.grades} placeholder="e.g. Attainment, Effort" onCommit={(v) => set(k, { grades: v })} />
          ))}
          {row('Guidance for drafts', 'goes into the prompt', (k, r) => (
            <Commit area rows={3} disabled={!r.on} aria-label={`${KIND_LABEL[k]}: guidance`} value={r.guidance}
              placeholder={k === 'subject' ? 'e.g. Cover reading and writing; mention the set text.' : k === 'tutor' ? 'e.g. Say how the pupil has settled into the year group.' : 'e.g. Mention a contribution to house life.'}
              onCommit={(v) => set(k, { guidance: v })} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Start a report cycle, or change one: name and date, which of the three report types are written,
 * and each type's length and options, taken from a template and adjusted.
 */
export function CycleDialog(props: { cycle?: Cycle; focus?: Kind; /** A suggested name and due date for a new cycle. */ name?: string; date?: string; onClose: () => void }) {
  const d = useData();
  const editing = props.cycle;
  const templates = d.settings.templates;
  const last = d.cycles[0];
  const sources: { id: string; name: string; limits: Partial<Record<Kind, Limit>> }[] = [
    ...templates,
    ...(last && !editing ? [{ id: '@last', name: `The same as ${last.name}`, limits: last.limits }] : []),
  ];
  const first = sources[0];
  const [name, setName] = useState(editing?.name ?? props.name ?? '');
  const [date, setDate] = useState(editing?.date ?? props.date ?? today());
  const [current, setCurrent] = useState(!editing);
  const [draft, setDraftState] = useState<Rules>(() => rules(structuredClone(editing?.limits ?? first?.limits ?? DEFAULT_LIMITS)));
  const [source, setSource] = useState(editing ? '' : first?.id ?? '');
  const [keep, setKeep] = useState(false);
  const [tplName, setTplName] = useState('');
  // The latest settings, read on save so that a number still being typed is not lost.
  const latest = useRef(draft);
  const setDraft = (r: Rules) => { latest.current = r; setDraftState(r); };

  const match = templates.find((t) => sameRules(t.limits, draft));
  const pick = (id: string) => {
    setSource(id);
    const s = sources.find((x) => x.id === id);
    if (s) setDraft(rules(structuredClone(s.limits)));
  };
  const on = KINDS.filter((k) => draft[k].on);
  // Turning a type off hides its reports for this cycle; say so if some are already written.
  const hidden = editing
    ? KINDS.filter((k) => !draft[k].on && d.reports.some((r) => r.cycleId === editing.id && r.kind === k && r.mine && r.text.trim()))
    : [];

  const save = async () => {
    const limits = latest.current;
    const title = name.trim();
    if (editing) {
      await db.cycles.update(editing.id, { name: title || editing.name, date: date || editing.date, limits });
    } else {
      const c = newCycle(title, date || today(), current, limits);
      await db.cycles.add(c);
      if (current) await setCurrentCycle(c.id);
    }
    if (keep && tplName.trim() && !templates.some((t) => sameRules(t.limits, limits)))
      await saveSettings({ templates: [...templates, { id: uid(), name: tplName.trim(), limits: structuredClone(limits) }] });
    d.toast(editing ? `${title || editing.name} updated` : `${title} started${current ? ' and is now the current cycle' : ''}`);
    props.onClose();
  };

  return (
    <Dialog title={editing ? `Cycle settings: ${editing.name}` : 'Start a report cycle'} onClose={props.onClose}
      footer={<>
        <span className="muted small">{on.length ? `Writing ${on.map((k) => KIND_LABEL[k]).join(', ')} reports` : 'No report types chosen'}</span>
        <span className="row">
          <button className="btn" onClick={props.onClose}>Cancel</button>
          <button className="btn primary" disabled={!editing && !name.trim()} onClick={save}>{editing ? 'Save' : 'Start cycle'}</button>
        </span>
      </>}>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <Field label="Cycle name"><input type="text" autoFocus={!editing} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Lent 2027 interim" style={{ width: 240 }} /></Field>
        <Field label="Due"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label={editing ? 'Apply a template' : 'Start from'}>
          <select value={editing ? match?.id ?? '' : source} onChange={(e) => pick(e.target.value)}>
            {(editing || !sources.length) && <option value="">{editing ? 'Custom' : 'The standard settings'}</option>}
            {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        {!editing && d.cycles.length > 0 && (
          <label className="check" style={{ paddingBottom: 7 }}><input type="checkbox" checked={current} onChange={(e) => setCurrent(e.target.checked)} /> Make it the current cycle</label>
        )}
      </div>

      <p className="muted small">
        Choose which reports you are writing this time and set each one to what the school asks for. Under the minimum or over the maximum shows amber while you write; over the hard maximum is red and stops a report being marked final, so set it to what iSAMS will accept.
      </p>
      <RuleTable value={draft} onPatch={(k, p) => setDraft({ ...latest.current, [k]: applyPatch(latest.current[k], p) })} focus={props.focus} />

      {hidden.length > 0 && (
        <div className="callout warn">
          {hidden.map((k) => KIND_LABEL[k]).join(' and ')} reports already written in this cycle stay saved, but are hidden while that type is not part of the cycle.
        </div>
      )}
      <div className="row small" style={{ minHeight: 32 }}>
        {match ? (
          <span className="muted">These are the settings of the template <b>{match.name}</b>.</span>
        ) : (
          <>
            <label className="check"><input type="checkbox" checked={keep} onChange={(e) => { setKeep(e.target.checked); if (!tplName) setTplName(name.trim()); }} /> Save these settings as a template</label>
            {keep && <input type="text" value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="Template name" aria-label="Template name" style={{ width: 220 }} />}
          </>
        )}
      </div>
    </Dialog>
  );
}

/** One line per report type, for cycle and template lists. */
export function RuleLines({ limits }: { limits: Partial<Record<Kind, Limit>> }) {
  const R = rules(limits);
  return (
    <span className="rulelines">
      {KINDS.map((k) => (
        <span key={k} className={R[k].on ? '' : 'muted'}><b>{KIND_LABEL[k]}</b> {ruleSummary(R[k], true)}</span>
      ))}
    </span>
  );
}

const longDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Closed and archived on 10 December 2026". */
export const closedOn = (c: Cycle) => (c.closed ? `Closed and archived on ${longDay(c.closed)}` : '');

/**
 * Close a cycle and archive it, once its reports are done. Shows where every set stands and whether each iSAMS
 * file went out, then keeps the cycle as it is, read-only, and offers to start the next one.
 */
export function CloseCycleDialog(props: { cycle: Cycle; onClose: () => void }) {
  const d = useData();
  const c = props.cycle;
  const sum = useMemo(() => closeSummary(c, d.groups, d.reports, d.templates), [c, d.groups, d.reports, d.templates]);
  const written = sum.sets.filter((s) => s.started);
  const idle = sum.sets.filter((s) => !s.started);
  const unsent = sum.files.filter((f) => f.state === 'unsent');
  const days = d.settings.lastBackup ? Math.floor((Date.now() - Date.parse(d.settings.lastBackup)) / 864e5) : -1;
  const [anyway, setAnyway] = useState(false);
  const [startNext, setStartNext] = useState(!d.cycles.some((x) => x.id !== c.id && !x.closed && x.date > c.date));
  const [busy, setBusy] = useState(false);
  const [next, setNext] = useState(false);
  const blocked = sum.open > 0 && !anyway;

  if (next) {
    const n = nextTerm(cycleEnd(c));
    return <CycleDialog name={n.name} date={n.date} onClose={props.onClose} />;
  }

  const close = async () => {
    setBusy(true);
    await closeCycle(c.id);
    d.toast(`${c.name} closed and archived`);
    if (startNext) setNext(true);
    else props.onClose();
  };

  return (
    <Dialog title={`Close and archive ${c.name}`} onClose={props.onClose}
      footer={<>
        <label className="check small">
          <input type="checkbox" checked={startNext} onChange={(e) => setStartNext(e.target.checked)} /> Then start the next cycle
        </label>
        <span className="row">
          <button className="btn" onClick={props.onClose}>Cancel</button>
          <button className="btn primary" disabled={blocked || busy} onClick={close}><Icon name="lock" size={14} /> Close and archive</button>
        </span>
      </>}>
      <p className="small" style={{ margin: 0 }}>
        Closing archives the cycle. Every report, grade and iSAMS file in it is kept exactly as it stands, read-only, as the history the next cycle draws on:
        previous reports and last time’s targets beside each draft, grade changes on the Progress page, and your finished reports as examples of your voice.
        Notes written after today go towards the next cycle. If something needs changing later, reopen the cycle under Settings.
      </p>

      {!written.length ? (
        <div className="callout warn">Nothing has been written in {c.name} yet. Closing keeps it as an empty cycle.</div>
      ) : sum.open === 0 ? (
        <div className="callout ok"><b>All {plural(sum.final, 'report')} {sum.final === 1 ? 'is' : 'are'} final.</b> Nothing is left to finish.</div>
      ) : (
        <div className="callout warn">
          <b>{plural(sum.open, 'report')} {sum.open === 1 ? 'is' : 'are'} not final</b> ({sum.final} of {sum.final + sum.open} are). Closing keeps {sum.open === 1 ? 'it' : 'them'} as {sum.open === 1 ? 'it stands' : 'they stand'}: only final reports are used as examples of your writing.
          <label className="check" style={{ marginTop: 8 }}><input type="checkbox" checked={anyway} onChange={(e) => setAnyway(e.target.checked)} /> Close it with {sum.open === 1 ? 'this report' : 'these reports'} unfinished</label>
        </div>
      )}

      {written.length > 0 && (
        <div className="tablewrap">
          <table>
            <thead><tr><th>Set</th><th>Report</th><th>Final</th><th>In draft</th><th>Not started</th></tr></thead>
            <tbody>
              {written.map((s) => (
                <tr key={s.group.id}>
                  <td><b style={{ fontWeight: 600 }}>{s.group.name}</b></td>
                  <td className="muted small">{KIND_LABEL[s.kind]}{s.group.subject && s.kind === 'subject' ? ` · ${s.group.subject}` : ''}</td>
                  <td>{s.final === s.total ? <span className="pill ok"><Icon name="check" size={11} /> {s.final} of {s.total}</span> : `${s.final} of ${s.total}`}</td>
                  <td className={s.draft ? '' : 'muted'}>{s.draft}</td>
                  <td className={s.todo ? '' : 'muted'}>{s.todo}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {idle.length > 0 && (
        <p className="muted small" style={{ margin: 0 }}>Not written in this cycle: {andList(idle.map((s) => `${s.group.name} (${KIND_LABEL[s.kind]})`))}.</p>
      )}

      {sum.files.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <h3>iSAMS {sum.files.length === 1 ? 'file' : 'files'}</h3>
          {sum.files.map((f) => (
            <div key={f.id} className="spread small">
              <span>{f.label}</span>
              {f.state === 'sent'
                ? <span className="pill ok">Downloaded filled</span>
                : f.state === 'unsent'
                  ? <span className="pill warn">Never downloaded filled</span>
                  : <span className="pill">No record of a fill</span>}
            </div>
          ))}
          {unsent.length > 0 && (
            <p className="muted small" style={{ margin: 0 }}>
              The app has no record of downloading {unsent.length === 1 ? 'this file' : 'these files'} filled for upload. If the reports reached iSAMS another way, that is fine;
              otherwise fill {unsent.length === 1 ? 'it' : 'them'} on the Export screen before closing. A closed cycle’s files are kept but no longer filled.
            </p>
          )}
        </div>
      )}

      <div className="spread small" style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
        <span className={days < 0 || days > 0 ? '' : 'muted'}>
          {days < 0 ? 'No backup yet. A backup now keeps this cycle safe if the browser’s data is ever cleared.' : days === 0 ? 'Backed up today.' : `Last backed up ${plural(days, 'day')} ago. A fresh backup keeps this cycle safe.`}
        </span>
        {days !== 0 && <button className="btn sm" onClick={() => { props.onClose(); d.go('settings'); }}>Back up first</button>}
      </div>
    </Dialog>
  );
}

/** Reopen a closed cycle after asking; it becomes the current cycle if no other open cycle is. */
export async function confirmReopen(c: Cycle, cycles: Cycle[], toast: (m: string) => void) {
  const other = cycles.find((x) => x.id !== c.id && x.current && !x.closed);
  if (!confirm(`Reopen ${c.name}? Its reports can be changed again${other ? `. ${other.name} stays the current cycle` : ', and it becomes the current cycle'}.`)) return;
  await reopenCycle(c.id);
  toast(`${c.name} reopened`);
}
