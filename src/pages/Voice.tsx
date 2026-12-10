import { useMemo } from 'react';
import { db, saveSettings } from '../db';
import { notesBehind } from '../lib/brief';
import { fingerprint, pickExemplars } from '../lib/voice';
import { fullName, type Voice } from '../types';
import { Commit, Field, Icon, useData } from '../ui';

const TONES = [
  'Warm and personal',
  'Formal and traditional',
  'Dry wit where it suits the pupil',
  'Direct and candid',
  'Encouraging',
  'Brisk and economical',
];

export function VoicePage() {
  const d = useData();
  const v = d.settings.voice;
  const set = (patch: Partial<Voice>) => saveSettings({ voice: { ...v, ...patch } });
  const mine = useMemo(() => d.reports.filter((r) => r.mine && r.status === 'final' && r.text.trim().length > 120), [d.reports]);
  const print = useMemo(() => fingerprint(mine, d.pupilMap), [mine, d.pupilMap]);
  const withNotes = useMemo(() => new Set(mine.filter((r) => notesBehind(d, r).length).map((r) => r.id)), [mine, d]); // eslint-disable-line
  const auto = useMemo(() => pickExemplars(mine, [], 'subject', 4, (r) => withNotes.has(r.id)).map((r) => r.id), [mine, withNotes]);
  const chosen = v.exemplarIds.filter((id) => mine.some((r) => r.id === id));
  const toggle = (id: string) => set({ exemplarIds: chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id].slice(-6) });
  const lessons = [...d.lessons].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div className="page">
      <header>
        <h1>My voice</h1>
        <p>Drafts are written from three things: what you tell the app about how you write, reports you have actually written, and the changes you make to its drafts. The more of each, the less editing you do.</p>
      </header>

      <div className="card stack">
        <h2>1. How you write</h2>
        <Field label="Your name" hint="as it appears as the author in iSAMS exports; used to recognise your own past reports">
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
            <Commit area value={v.banned} placeholder="e.g. a pleasure to teach, conscientious, lovely" onCommit={(x) => set({ banned: x })} />
          </Field>
        </div>
        <Field label="Anything else about how you write" hint="habits, house style, how you handle bad news">
          <Commit area value={v.extra} placeholder="e.g. I refer to prep, not homework. I name the specific piece of work. When a pupil is underperforming I say so in the second sentence." onCommit={(x) => set({ extra: x })} />
        </Field>
      </div>

      <div className="card stack mt">
        <div className="spread">
          <h2>2. Reports you have written</h2>
          <span className="pill">{mine.length} of your own reports on file</span>
        </div>
        {print.length ? (
          <div className="callout">
            <h3 style={{ color: 'inherit', marginBottom: 4 }}>What the app has measured in your writing</h3>
            <ul style={{ margin: 0, paddingLeft: 18 }}>{print.map((l) => <li key={l}>{l}</li>)}</ul>
          </div>
        ) : (
          <div className="callout warn">
            Import at least a few reports you have written (Import from iSAMS, marked as your own) and the app will measure your sentence lengths and habits and pass them to every draft.
            <div style={{ marginTop: 8 }}><button className="btn sm" onClick={() => d.go('import')}><Icon name="down" size={13} /> Import past reports</button></div>
          </div>
        )}
        {mine.length > 0 && (
          <>
            <p className="muted small">
              Each prompt includes a handful of your reports as models, with names removed. {withNotes.size > 0 && `Where the notes a report was written from are on file (marked below), they go in beside it, so the drafts learn how you turn notes into a report. `}{chosen.length ? `You have chosen ${chosen.length}.` : 'The app picks a recent spread automatically (marked below); tick up to six to choose your own best work instead.'}
            </p>
            <div className="tablewrap" style={{ maxHeight: 380 }}>
              <table>
                <tbody>
                  {mine.slice().sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 80).map((r) => {
                    const p = d.pupilMap.get(r.pupilId);
                    const on = chosen.includes(r.id);
                    return (
                      <tr key={r.id} className="click" onClick={() => toggle(r.id)}>
                        <td><input type="checkbox" checked={on} readOnly aria-label="Use as a model" /></td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <b style={{ fontWeight: 600 }}>{p ? fullName(p) : 'Pupil'}</b>
                          <div className="muted small">{d.cycleMap.get(r.cycleId)?.name}</div>
                          {!chosen.length && auto.includes(r.id) && <span className="pill info">auto</span>}
                          {withNotes.has(r.id) && <span className="pill">with notes</span>}
                        </td>
                        <td className="past">{r.text.length > 260 ? `${r.text.slice(0, 260)}…` : r.text}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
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
