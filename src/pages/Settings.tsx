import { useEffect, useState } from 'react';
import { db, mergeSettings, saveSettings, setCurrentCycle, uid, wipeAll } from '../db';
import { makeBackup, restoreBackup } from '../lib/backup';
import { loadDemo, removeDemo } from '../lib/demo';
import { numberHeadings } from '../lib/progress';
import { DEFAULT_LIMITS, rules, sameRules, type Cycle, type LimitTemplate } from '../types';
import { Commit, Field, Icon, useData } from '../ui';
import { applyPatch, closedOn, CloseCycleDialog, confirmReopen, CycleDialog, RuleLines, RuleTable } from './Cycle';
import { ScaleControl } from './Progress';
import { DescriptorsButton } from './Descriptors';

export function SettingsPage() {
  const d = useData();
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [rpass, setRpass] = useState('');
  const [file, setFile] = useState<File | null>(d.restoreFile);
  useEffect(() => { if (d.restoreFile) setFile(d.restoreFile); }, [d.restoreFile]);
  const [msg, setMsg] = useState('');
  const [dialog, setDialog] = useState<{ cycle?: Cycle } | null>(null);
  const [shutting, setShutting] = useState<Cycle | null>(null);
  const [openTpl, setOpenTpl] = useState('');
  const templates = d.settings.templates;
  const saveTemplates = (t: LimitTemplate[]) => saveSettings({ templates: t });
  // Read, change and write in one transaction, so quick edits one after another all land on the saved template.
  const updateTemplate = (id: string, fn: (t: LimitTemplate) => LimitTemplate) =>
    db.transaction('rw', db.settings, async () => {
      const cur = mergeSettings((await db.settings.get('app'))?.value);
      await db.settings.put({ key: 'app', value: { ...cur, templates: cur.templates.map((t) => (t.id === id ? fn(t) : t)) } });
    });
  const hasDemo = d.pupils.some((p) => p.isamsId.startsWith('DEMO'));

  return (
    <div className="page">
      <header><h1>Settings</h1></header>

      <div className="card stack">
        <div className="spread">
          <h2>Report cycles</h2>
          <button className="btn sm" onClick={() => setDialog({})}><Icon name="plus" size={13} /> Start a cycle</button>
        </div>
        <p className="muted small">Each cycle says which of your English Teacher, Tutor and Houseparent reports are written, the hard limit iSAMS accepts (every report runs to within 10% of it) and what each must contain. Start a cycle from a template and adjust it; changing a cycle never alters the template. The current cycle is the one you are writing. When its reports are done, close it: a closed cycle is archived, its reports kept read-only as the history later cycles draw on, and it can be reopened if something needs changing.</p>
        {d.cycles.map((c) => {
          const tpl = templates.find((t) => sameRules(t.limits, c.limits));
          return (
            <div key={c.id} className="row" style={{ borderTop: '1px solid var(--line)', paddingTop: 12, alignItems: 'flex-start', flexWrap: 'nowrap' }}>
              <div className="grow stack" style={{ gap: 4 }}>
                <span className="row" style={{ gap: 8 }}>
                  <b style={{ fontWeight: 600 }}>{c.name}</b>
                  <span className="muted small">due {new Date(c.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                  {c.current && !c.closed && <span className="pill ok">Current</span>}
                  {c.closed && <span className="pill" title={closedOn(c)}><Icon name="lock" size={11} /> Closed {new Date(c.closed).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>}
                  <span className="muted small">{tpl ? `· template: ${tpl.name}` : '· custom settings'}</span>
                </span>
                <RuleLines limits={c.limits} />
              </div>
              <span className="row" style={{ flexWrap: 'nowrap' }}>
                {!c.closed && <button className="btn sm" onClick={() => setDialog({ cycle: c })}>Edit</button>}
                {!tpl && (
                  <button className="btn sm" title="Keep these settings as a reusable template"
                    onClick={() => { const name = prompt('Name for this template', c.name); if (name?.trim()) saveTemplates([...templates, { id: uid(), name: name.trim(), limits: structuredClone(c.limits) }]); }}>
                    Save as template
                  </button>
                )}
                {!c.current && !c.closed && <button className="btn sm" onClick={() => setCurrentCycle(c.id)}>Make current</button>}
                {c.closed
                  ? <button className="btn sm" onClick={() => confirmReopen(c, d.cycles, d.toast)}>Reopen</button>
                  : <button className="btn sm" title="Archive this cycle once its reports are done" onClick={() => setShutting(c)}><Icon name="lock" size={13} /> Close</button>}
                <button className="btn ghost sm danger" aria-label="Delete cycle"
                  onClick={async () => {
                    const n = d.reports.filter((r) => r.cycleId === c.id).length;
                    if (!confirm(`Delete "${c.name}"${n ? ` and its ${n} reports` : ''}? This cannot be undone.`)) return;
                    await db.reports.bulkDelete(d.reports.filter((r) => r.cycleId === c.id).map((r) => r.id));
                    await db.templates.bulkDelete(d.templates.filter((t) => t.cycleId === c.id).map((t) => t.id));
                    await db.cycles.delete(c.id);
                  }}><Icon name="trash" size={14} /></button>
              </span>
            </div>
          );
        })}
        {!d.cycles.length && <p className="muted small">No cycles yet.</p>}
      </div>

      <div className="card stack mt">
        <div className="spread">
          <h2>Cycle templates</h2>
          <button className="btn sm" onClick={() => { const id = uid(); saveTemplates([...templates, { id, name: 'New template', limits: structuredClone(DEFAULT_LIMITS) }]); setOpenTpl(id); }}><Icon name="plus" size={13} /> Add template</button>
        </div>
        <p className="muted small">A template is the settings for one kind of reporting round, such as interim grades with a short comment or full end-of-year reports: for each of English Teacher, Tutor and Houseparent, whether it is written, the hard limit, whether spaces count, whether a target is required, paragraphs, grade headings and guidance for drafts. The two supplied are starting points, not your school's figures.</p>
        {templates.map((t) => {
          const used = d.cycles.filter((c) => sameRules(c.limits, t.limits)).length;
          const open = openTpl === t.id;
          return (
            <div key={t.id} className="stack" style={{ borderTop: '1px solid var(--line)', paddingTop: 12, gap: 10 }}>
              <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                <div className="grow stack" style={{ gap: 4 }}>
                  {open
                    ? <Field label="Template name"><Commit value={t.name} onCommit={(v) => updateTemplate(t.id, (x) => ({ ...x, name: v.trim() || x.name }))} style={{ width: 260 }} /></Field>
                    : <span className="row" style={{ gap: 8 }}><b style={{ fontWeight: 600 }}>{t.name}</b><span className="muted small">{used ? `used by ${used} cycle${used === 1 ? '' : 's'}` : 'not in use'}</span></span>}
                  {!open && <RuleLines limits={t.limits} />}
                </div>
                <span className="row" style={{ flexWrap: 'nowrap' }}>
                  <button className="btn sm" onClick={() => setOpenTpl(open ? '' : t.id)}>{open ? 'Done' : 'Edit'}</button>
                  <button className="btn ghost sm" title="Make a copy to adjust" onClick={() => { const id = uid(); saveTemplates([...templates, { id, name: `${t.name} (copy)`, limits: structuredClone(t.limits) }]); setOpenTpl(id); }}>Copy</button>
                  <button className="btn ghost sm danger" aria-label="Delete template" onClick={() => confirm(`Delete the template "${t.name}"? Cycles keep their settings.`) && saveTemplates(templates.filter((x) => x.id !== t.id))}><Icon name="trash" size={14} /></button>
                </span>
              </div>
              {open && <RuleTable value={t.limits} onPatch={(k, p) => updateTemplate(t.id, (x) => { const R = rules(x.limits); return { ...x, limits: { ...R, [k]: applyPatch(R[k], p) } }; })} />}
            </div>
          );
        })}
        {!templates.length && <p className="muted small">No templates. Add one, or set up a cycle and choose "Save as template".</p>}
      </div>

      <div className="card stack mt">
        <div className="spread">
          <h2>Grades and subjects</h2>
          <DescriptorsButton />
        </div>
        <p className="muted small">
          Behaviour, Participation, Preparation and Quality of Work grades mean exactly what the school's Attitude to Learning descriptors say, and every prompt carries them:
          1 excellent, 2 good, 3 sound with room for improvement, 4 needs work, 5 a real concern. For the Fifth Form, Attainment is read as the current GCSE grade.
        </p>
        <Field label="Low-emphasis subjects" hint="Never a headline in tutor or houseparent reports; mentioned only when a grade there is well apart from the rest. Comma-separated; a subject matches if its name contains one of these.">
          <Commit area rows={2} value={d.settings.minorSubjects} onCommit={(v) => saveSettings({ minorSubjects: v })} />
        </Field>
        <h3 className="mt">Grade scales</h3>
        <p className="muted small">Letter grades, percentages, marks out of a total and words such as Good or Excellent are put in order automatically. Numbered grades follow the school's scale, 1 best and 5 weakest, wherever every number under a heading lies between 1 and 5; change any heading that runs the other way. A heading with other numbers (GCSE 9 to 1, say) is not guessed: set it here, and until then a change is marked • and drafts are told only what the grade was.</p>
        {(() => {
          const headings = numberHeadings(d.reports);
          return headings.length ? headings.map((h) => (
            <div key={h} className="row" style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}>
              <span style={{ minWidth: 160, fontWeight: 600 }}>{h}</span>
              <ScaleControl heading={h} />
            </div>
          )) : <p className="muted small">No numbered grades on record yet. They appear here once grades are imported.</p>;
        })()}
      </div>

      <div className="card stack mt">
        <h2>Privacy when drafting</h2>
        <p className="muted small">Pupil names, teacher names (Mr, Mrs, Dr and so on) and email addresses are always replaced before a prompt is shown. Add anything else that could identify a child or the school: the school's name, house names, a distinctive nickname, a place.</p>
        <Field label="Also hide these words" hint="one per line or comma-separated">
          <Commit area rows={3} value={d.settings.hideWords} placeholder="e.g. the school's name, house names, the town" onCommit={(v) => saveSettings({ hideWords: v })} />
        </Field>
        <Field label="Pupils per prompt" hint="as many as fit means the fewest round trips; smaller batches give Claude less to hold at once">
          <select value={d.settings.perPrompt} onChange={(e) => saveSettings({ perPrompt: Number(e.target.value) })} style={{ width: 220 }}>
            <option value={0}>As many as fit (recommended)</option>
            {[6, 10, 16, 20, 30, 40].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </Field>
      </div>

      <div className="card stack mt">
        <h2>Backup and restore</h2>
        <p className="muted small">
          Your work is stored in this browser on this device and nowhere else. A backup is a single file, encrypted with a passphrase you choose; keep it somewhere the school allows for pupil data. There is no way to recover a forgotten passphrase.
          {d.settings.lastBackup && <> Last backup: {new Date(d.settings.lastBackup).toLocaleDateString('en-GB')}.</>}
        </p>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <Field label="Passphrase"><input type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="new-password" /></Field>
          <Field label="Again"><input type="password" value={pass2} onChange={(e) => setPass2(e.target.value)} autoComplete="new-password" /></Field>
          <button className="btn primary" disabled={pass.length < 10 || pass !== pass2}
            onClick={async () => { await makeBackup(pass); setPass(''); setPass2(''); d.toast('Encrypted backup downloaded'); }}>
            <Icon name="lock" /> Download backup
          </button>
          {pass && pass.length < 10 && <span className="muted small">At least 10 characters.</span>}
        </div>
        <div className="row" style={{ alignItems: 'flex-end', borderTop: '1px solid var(--line)', paddingTop: 12 }}>
          <Field label="Restore from a backup file">
            {d.restoreFile && file === d.restoreFile
              ? <span className="row"><span className="pill info">{file.name}</span><button className="btn ghost sm" onClick={() => { d.setRestoreFile(null); setFile(null); }}>Clear</button></span>
              : <input type="file" accept=".rwbackup,.json" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />}
          </Field>
          <Field label="Passphrase"><input type="password" value={rpass} onChange={(e) => setRpass(e.target.value)} /></Field>
          <button className="btn" disabled={!file || !rpass}
            onClick={async () => {
              if (!confirm('Restoring replaces everything currently in the app with the contents of the backup. Continue?')) return;
              try { await restoreBackup(file!, rpass); d.setRestoreFile(null); setFile(null); setMsg(''); setRpass(''); d.toast('Backup restored'); } catch (e) { setMsg((e as Error).message); }
            }}>Restore</button>
        </div>
        {msg && <div className="callout error">{msg}</div>}
      </div>

      <div className="card stack mt">
        <h2>Data</h2>
        <div className="row">
          {hasDemo ? (
            <button className="btn" onClick={async () => { await removeDemo(); d.toast('Demonstration set removed'); }}>Remove the demonstration set</button>
          ) : (
            <button className="btn" onClick={async () => { await loadDemo(); d.toast('Demonstration set loaded'); }}>Load a fictional demonstration set</button>
          )}
          <button className="btn danger" onClick={async () => { if (confirm('Erase every pupil, report, note and setting from this device? Make a backup first if you may want them again.') && confirm('This really cannot be undone. Erase everything?')) { await wipeAll(); d.toast('Everything erased'); } }}>
            Erase everything on this device
          </button>
        </div>
        <p className="muted small">At the end of a pupil's time with you, delete them under Pupils and sets; records should not be kept longer than the school's retention policy allows.</p>
      </div>
      {dialog && <CycleDialog cycle={dialog.cycle} onClose={() => setDialog(null)} />}
      {shutting && <CloseCycleDialog cycle={shutting} onClose={() => setShutting(null)} />}
    </div>
  );
}
