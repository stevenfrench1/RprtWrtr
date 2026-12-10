import { useMemo, useState } from 'react';
import { db, saveSettings } from '../db';
import { myWriting } from '../lib/brief';
import { learnText } from '../lib/learn';
import { pairNotes } from '../lib/samples';
import { fingerprint, recurringPhrases } from '../lib/voice';
import { KIND_LABEL, type Sample, type Voice } from '../types';
import { Commit, Field, Icon, useData } from '../ui';

const TONES = [
  'Warm and personal',
  'Formal and traditional',
  'Dry wit where it suits the pupil',
  'Direct and candid',
  'Encouraging',
  'Brisk and economical',
];

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const monthYear = (iso: string) => (iso ? new Date(iso).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : '');

export function VoicePage() {
  const d = useData();
  const v = d.settings.voice;
  const set = (patch: Partial<Voice>) => saveSettings({ voice: { ...v, ...patch } });
  const writing = useMemo(() => myWriting(d), [d.reports, d.samples, d.pupilMap, d.cycleMap]); // eslint-disable-line
  const print = useMemo(() => fingerprint(writing), [writing]);
  const phrases = useMemo(() => recurringPhrases(writing), [writing]);
  const long = writing.filter((w) => w.raw.trim().length > 80);
  const files = useMemo(() => {
    const m = new Map<string, Sample[]>();
    for (const s of d.samples) m.set(s.batch, [...(m.get(s.batch) ?? []), s]);
    return [...m.values()].sort((a, b) => b[0].date.localeCompare(a[0].date) || a[0].source.localeCompare(b[0].source));
  }, [d.samples]);
  const paired = useMemo(() => pairNotes(d.samples), [d.samples]);
  const usedNotes = useMemo(() => new Set([...paired.values()].map((p) => p.from)), [paired]);
  const finished = d.reports.filter((r) => r.mine && r.status === 'final' && r.text.trim()).length;
  const [paste, setPaste] = useState('');
  const lessons = [...d.lessons].sort((a, b) => b.date.localeCompare(a.date));
  const l = d.learned;
  const added = l?.files.filter((f) => !f.role).reduce((a, f) => a + f.added, 0) ?? 0;
  const had = l?.files.filter((f) => !f.role).reduce((a, f) => a + f.had, 0) ?? 0;
  const noteFiles = l?.files.filter((f) => f.role === 'notes') ?? [];
  const notesAdded = noteFiles.reduce((a, f) => a + f.added, 0);

  return (
    <div className="page">
      <header>
        <h1>My voice</h1>
        <p>Drop in reports you have written before and every draft is shaped by them: your sentence lengths, your recurring phrases, how you open and close, how long you usually write. The more you add, the less editing you do.</p>
      </header>

      <div className="card stack">
        <div className="spread">
          <h2>1. Reports you have written</h2>
          <span className="pill">{plural(writing.length, 'report')}{paired.size > 0 && `, ${paired.size} with notes`}</span>
        </div>

        {l && (
          <div className={`callout ${l.busy ? '' : l.files.length ? 'ok' : 'warn'}`}>
            {l.busy ? (
              <b>Reading your files…</b>
            ) : (
              <div className="spread" style={{ alignItems: 'flex-start' }}>
                <div>
                  {l.files.length > noteFiles.length && (
                    <div>
                      <b>{added ? `Added ${plural(added, 'report')} from ${plural(l.files.length - noteFiles.length, 'file')}.` : 'Nothing new in those files.'}</b>{' '}
                      {added > 0 && 'From now on, drafts are written in this style.'}
                      {had > 0 && ` ${plural(had, 'report was', 'reports were')} already here and ${had === 1 ? 'was' : 'were'} skipped.`}
                    </div>
                  )}
                  {noteFiles.length > 0 && (
                    <div>
                      <b>{notesAdded ? `Added notes on ${plural(notesAdded, 'pupil')} from ${plural(noteFiles.length, 'notes file')}.` : 'Nothing new in those notes.'}</b>{' '}
                      {notesAdded > 0 && 'They go into prompts beside the reports you wrote from them, not as examples of your writing.'}
                    </div>
                  )}
                  {l.failed.map((m) => <div key={m}>{m}</div>)}
                </div>
                <button className="btn ghost sm" aria-label="Dismiss" onClick={d.clearLearned}><Icon name="x" size={13} /></button>
              </div>
            )}
          </div>
        )}

        <label className="drop">
          <input type="file" multiple accept=".docx,.docm,.doc,.pdf,.txt,.md" hidden
            onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ''; if (fs.length) d.addFiles(fs); }} />
          <Icon name="down" size={22} />
          <div style={{ fontWeight: 600, marginTop: 6 }}>Drop old reports here, or anywhere in the app</div>
          <div className="muted small">Word, PDF or text files, as many as you like, in any layout. Each report is read on this device and kept as an example of how you write. There is nothing to fill in.</div>
          <div className="muted small">Have the notes you wrote them from? Drop those in too, in a file named like the reports with “Notes” added (Y9 Dec2425 Notes for Y9 Dec2425), and drafts will see how you turn notes into a report.</div>
        </label>

        {long.length >= 3 ? (
          <div className="callout">
            <h3 style={{ color: 'inherit', marginBottom: 4 }}>What the app has noticed in your writing</h3>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              <li>Your reports usually run to about {median(long.map((w) => w.raw.trim().length))} characters ({median(long.map((w) => (w.raw.match(/\S+/g) ?? []).length))} words). Drafts aim for that, within the cycle's limit.</li>
              {print.map((x) => <li key={x}>{x}</li>)}
              {phrases.length > 0 && <li>Phrases you return to: {phrases.map((p) => `“${p.phrase}” (${Math.round(p.share * 100)}%)`).join(', ')}.</li>}
            </ul>
            <p className="small" style={{ marginTop: 6 }}>All of this, and a handful of your reports chosen to suit each set, go into every prompt with names removed.</p>
          </div>
        ) : (
          <p className="muted small">Add at least three reports and the app will start measuring your style.</p>
        )}

        {(files.length > 0 || finished > 0) && (
          <div className="stack" style={{ gap: 6 }}>
            {files.map((f) => {
              const isNotes = f[0].role === 'notes';
              const used = isNotes ? f.filter((s) => usedNotes.has(s.id)).length : f.filter((s) => paired.has(s.id)).length;
              const facts = isNotes
                ? [`notes on ${plural(f.length, 'pupil')}`, used ? `${used} beside ${used === 1 ? 'its report' : 'their reports'}` : 'no reports of the same name yet', monthYear(f[0].date)]
                : [plural(f.length, 'report'), used ? `${used} with notes` : '', f[0].level, f[0].kind === 'subject' ? f[0].subject : KIND_LABEL[f[0].kind], monthYear(f[0].date)];
              return (
                <details key={f[0].batch} className="libfile">
                  <summary>
                    <span className="grow"><b>{f[0].source}</b> <span className="muted small">{facts.filter(Boolean).join(' · ')}</span></span>
                    <button className="btn ghost sm" aria-label={`Remove ${f[0].source}`} title={isNotes ? "Remove this file's notes" : "Remove this file's reports"}
                      onClick={async (e) => { e.preventDefault(); await db.samples.bulkDelete(f.map((s) => s.id)); d.toast(`Removed ${f[0].source}`); }}>
                      <Icon name="trash" size={14} />
                    </button>
                  </summary>
                  {isNotes && !used && (
                    <p className="muted small" style={{ margin: '6px 0' }}>
                      Notes are paired with the reports of the same names in a file named the same way without “Notes”. None of those reports are here yet; drop that file in to pair them.
                    </p>
                  )}
                  {f.map((s) => (
                    <div key={s.id} className="row past" style={{ alignItems: 'flex-start', flexWrap: 'nowrap', padding: '6px 0', borderTop: '1px solid var(--line)' }}>
                      <span className="grow">{isNotes && <b style={{ fontWeight: 600 }}>{s.name}: </b>}{s.text}</span>
                      <button className="btn ghost sm" aria-label={isNotes ? 'Remove these notes' : 'Remove this report'} onClick={() => db.samples.delete(s.id)}><Icon name="x" size={13} /></button>
                    </div>
                  ))}
                </details>
              );
            })}
            {finished > 0 && (
              <div className="libfile"><b>Finished in RprtWrtr</b> <span className="muted small">{plural(finished, 'report')} you marked final or imported from iSAMS as your own</span></div>
            )}
          </div>
        )}

        <details>
          <summary className="muted small">Or paste reports (one per paragraph)</summary>
          <div className="stack" style={{ marginTop: 8 }}>
            <textarea rows={5} className="serif" value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Paste reports from an email or an old document, with a blank line between each." />
            <div>
              <button className="btn" disabled={!paste.trim()}
                onClick={async () => {
                  const r = await learnText(paste);
                  if (!r) return d.toast('No reports found in that text; each needs to be a sentence or two at least.');
                  setPaste('');
                  d.toast(r.added ? `Added ${plural(r.added, 'report')}` : 'Those reports are already here');
                }}>
                Add
              </button>
            </div>
          </div>
        </details>
      </div>

      <div className="card stack mt">
        <h2>2. Anything else about how you write <span className="muted small" style={{ fontWeight: 400 }}>(optional)</span></h2>
        <p className="muted small">Your reports above already say most of this. Add anything they would not show.</p>
        <Field label="Your name" hint="as it appears as the author in iSAMS; used to pick out your own reports from documents that hold several teachers' reports">
          <Commit value={v.teacherName} placeholder="e.g. S French" onCommit={(x) => set({ teacherName: x })} />
        </Field>
        <div>
          <div className="field" style={{ fontSize: 12.5, fontWeight: 500, marginBottom: 6 }}>Register</div>
          <div className="row">
            {TONES.map((t) => {
              const on = v.tone.includes(t);
              return <button key={t} className={`pill ${on ? 'ok' : ''}`} style={{ border: 0, cursor: 'pointer', padding: '4px 11px' }} onClick={() => set({ tone: on ? v.tone.filter((x) => x !== t) : [...v.tone, t] })}>{t}</button>;
            })}
            <label className="check small"><input type="checkbox" checked={v.contractions} onChange={(e) => set({ contractions: e.target.checked })} /> I use contractions (isn't, he's)</label>
          </div>
        </div>
        <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <Field label="How do you usually open a report?">
            <Commit area value={v.opening} placeholder="e.g. Usually with the single most important thing about the term, not with a summary of the course." onCommit={(x) => set({ opening: x })} />
          </Field>
          <Field label="How do you usually close?">
            <Commit area value={v.closing} placeholder="e.g. With the target, stated plainly. Never with good wishes for the holiday." onCommit={(x) => set({ closing: x })} />
          </Field>
          <Field label="Turns of phrase that are yours">
            <Commit area value={v.favourites} placeholder="e.g. 'more of that, please'; 'a term of two halves'" onCommit={(x) => set({ favourites: x })} />
          </Field>
          <Field label="Words and phrases you would never write" hint="one per line or comma-separated; also flagged in checks">
            <Commit area value={v.banned} placeholder="e.g. conscientious, lovely, journey" onCommit={(x) => set({ banned: x })} />
          </Field>
        </div>
        <Field label="Anything else about how you write" hint="habits, house style, how you handle bad news">
          <Commit area value={v.extra} placeholder="e.g. I refer to prep, not homework. I name the specific piece of work. When a pupil is underperforming I say so in the second sentence." onCommit={(x) => set({ extra: x })} />
        </Field>
      </div>

      <div className="card stack mt">
        <div className="spread">
          <h2>3. What your edits have taught it</h2>
          <span className="pill">{lessons.length} recorded</span>
        </div>
        <p className="muted small">
          When you mark a drafted report final, the app compares it with the draft and keeps what you changed. The eight most recent changes go into each new prompt, so the same correction should not be needed twice. Delete any that were one-offs.
        </p>
        {lessons.slice(0, 30).map((l) => (
          <div key={l.id} className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
            <div className="grow past">
              <div><span className="pill error">Draft</span> <s style={{ color: 'var(--muted)' }}>{l.before || '(nothing)'}</s></div>
              <div style={{ marginTop: 3 }}><span className="pill ok">You</span> {l.after || '(cut)'}</div>
            </div>
            <button className="btn ghost sm" aria-label="Forget this" onClick={() => db.lessons.delete(l.id)}><Icon name="trash" size={14} /></button>
          </div>
        ))}
        {!lessons.length && <p className="muted small">Nothing yet. It starts learning with your first edited draft.</p>}
      </div>
    </div>
  );
}
