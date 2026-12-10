import { useRef, useState } from 'react';
import { db, newCycle, saveSettings, setCurrentCycle, today, uid } from '../db';
import { DEFAULT_LIMITS, KIND_LABEL, KINDS, rule, rules, ruleSummary, sameRules, type Cycle, type Kind, type Limit, type Rule } from '../types';
import { Commit, Dialog, Field, useData } from '../ui';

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
export function CycleDialog(props: { cycle?: Cycle; focus?: Kind; /** A suggested name for a new cycle. */ name?: string; onClose: () => void }) {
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
  const [date, setDate] = useState(editing?.date ?? today());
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
