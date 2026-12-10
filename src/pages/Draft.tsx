import { useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../db';
import { fixPromptFor, notesFor, promptFor } from '../lib/brief';
import { parseReply, type Parsed } from '../lib/prompt';
import { batchSize, fullName, knownAs, rule, ruleSummary, type Cycle, type Group, type Pupil, type Report } from '../types';
import { copyText, Dialog, Field, Icon, useData } from '../ui';

const CLAUDE = 'https://claude.ai/new';

/**
 * Drafting by copy and paste: the app builds a prompt with names removed, you
 * paste it into Claude, and paste the reply back; names are restored here.
 * With `fix`, the reports given are brought inside the length band instead,
 * keeping their wording.
 */
export function DraftDialog(props: { cycle: Cycle; group: Group; reports: Report[]; single?: Report; fix?: boolean; onClose: () => void; onApplied: () => void }) {
  const d = useData();
  const { cycle, group, single, fix } = props;
  const candidates = single ? [single] : props.reports;
  const [picked, setPicked] = useState<Set<string>>(() => new Set(candidates.filter((r) => single || fix || !r.text.trim()).map((r) => r.id)));
  const [instruction, setInstruction] = useState('');
  const [chunk, setChunk] = useState(0);
  const [step, setStep] = useState<1 | 2>(1);
  const [reply, setReply] = useState('');
  const [copied, setCopied] = useState(false);
  const setup = rule(cycle.limits[group.kind]);
  const per = single ? 1 : batchSize(d.settings.perPrompt, setup);

  const batch = candidates.filter((r) => picked.has(r.id));
  const chunks = useMemo(() => {
    const out: Report[][] = [];
    for (let i = 0; i < batch.length; i += per) out.push(batch.slice(i, i + per));
    return out;
  }, [batch.map((r) => r.id).join(), per]); // eslint-disable-line
  const now = chunks[Math.min(chunk, chunks.length - 1)] ?? [];
  const built = useMemo(
    () => (!now.length ? null : fix ? fixPromptFor(d, cycle, group, now) : promptFor(d, cycle, group, now, instruction, !!single)),
    [now, instruction, d.notes, d.settings], // eslint-disable-line
  );
  const leaks = built?.masker.leaks() ?? [];
  const parsed: Parsed[] = useMemo(
    () => (built && reply.trim() ? parseReply(reply, built.masker, now.map((x) => d.pupilMap.get(x.pupilId)!), setup.paragraphs) : []),
    [reply, built], // eslint-disable-line
  );
  const missing = now.filter((r) => !parsed.some((p) => p.pupilId === r.pupilId));
  const nameOf = (r: Report) => fullName(d.pupilMap.get(r.pupilId)!);
  // Pupils going into this prompt with no notes, and notes typed against another record of the same name
  // (a pupil imported twice), which would otherwise never reach this pupil's report.
  const noNotes = now.filter((r) => !notesFor(d, r, cycle).length);
  const noNotesLine =
    now.length === 1
      ? 'There are no notes on this pupil in this prompt.'
      : noNotes.length === now.length
        ? `None of these ${now.length} pupils has any notes in this prompt.`
        : `${noNotes.length} of these ${now.length} pupils ${noNotes.length === 1 ? 'has' : 'have'} no notes in this prompt: ${noNotes.map(nameOf).join(', ')}.`;
  const strays = useMemo(() => {
    const reported = new Set(d.reports.filter((x) => x.cycleId === cycle.id).map((x) => x.pupilId));
    const same = (a: Pupil, b: Pupil) =>
      a.surname.trim().toLowerCase() === b.surname.trim().toLowerCase() &&
      [a.forename, knownAs(a)].some((x) => x && [b.forename, knownAs(b)].some((y) => y && x.trim().toLowerCase() === y.trim().toLowerCase()));
    return now.flatMap((r) => {
      const p = d.pupilMap.get(r.pupilId)!;
      const notes = d.notes.filter((n) => {
        const q = d.pupilMap.get(n.pupilId);
        return q && q.id !== p.id && !reported.has(q.id) && same(p, q);
      });
      return notes.length ? [{ r, notes }] : [];
    });
  }, [now, d.notes, d.reports, d.pupils]); // eslint-disable-line
  const adopt = async () => {
    await db.transaction('rw', db.notes, async () => {
      for (const s of strays) for (const n of s.notes) await db.notes.update(n.id, { pupilId: s.r.pupilId });
    });
    const k = strays.reduce((a, s) => a + s.notes.length, 0);
    d.toast(`${k} note${k === 1 ? '' : 's'} moved to ${strays.length === 1 ? nameOf(strays[0].r) : `${strays.length} pupils`} and added to this prompt`);
  };

  const filing = useRef(false);
  const apply = async () => {
    if (filing.current || !parsed.length) return;
    filing.current = true;
    const stamp = Date.now();
    await db.transaction('rw', db.reports, async () => {
      for (const p of parsed) {
        const r = now.find((x) => x.pupilId === p.pupilId);
        if (!r) continue;
        if (fix)
          // Keep the first draft for learning unless the report was untouched, so the length fix is not taken for your edits.
          await db.reports.update(r.id, { text: p.text, ...(r.text === r.aiDraft ? { aiDraft: p.text } : {}), copied: false, updatedAt: stamp });
        else await db.reports.update(r.id, { text: p.text, aiDraft: p.text, query: p.query, status: 'draft', copied: false, updatedAt: stamp });
      }
    });
    props.onApplied();
    d.toast(fix ? `${parsed.length} report${parsed.length === 1 ? '' : 's'} brought to length` : `${parsed.length} draft${parsed.length === 1 ? '' : 's'} in; names restored`);
    filing.current = false;
    if (chunk + 1 < chunks.length) {
      setChunk(chunk + 1);
      setReply('');
      setCopied(false);
      setStep(1);
    } else props.onClose();
  };
  // A complete reply files itself: every pupil in this prompt found, so there is nothing to decide.
  const complete = step === 2 && now.length > 0 && missing.length === 0 && parsed.length === now.length;
  useEffect(() => {
    if (!complete) return;
    const t = setTimeout(apply, 900);
    return () => clearTimeout(t);
  }, [complete, reply]); // eslint-disable-line
  const copy = async () => {
    await copyText(built!.prompt);
    setCopied(true);
    setStep(2);
    d.toast('Prompt copied; paste it into Claude, then paste the reply here');
  };

  return (
    <Dialog
      title={fix ? `Fix length: ${group.name}` : single ? `Redraft ${fullName(d.pupilMap.get(single.pupilId)!)}` : `Draft ${group.name}`}
      onClose={props.onClose}
      head={
        <div className="steps">
          <span data-n="1" className={step === 1 ? 'on' : ''}>Copy the prompt</span>
          <span data-n="2" className={step === 2 ? 'on' : ''}>Paste the reply</span>
        </div>
      }
      footer={
        step === 1 ? (
          <>
            <span className="muted small">{chunks.length > 1 ? `Prompt ${chunk + 1} of ${chunks.length} · ` : ''}{now.length} pupil{now.length === 1 ? '' : 's'}</span>
            <span className="row">
              <button className="btn" disabled={!built} onClick={copy} title="Copy the prompt and go to step 2">
                <Icon name="copy" /> {copied ? 'Copied' : 'Copy only'}
              </button>
              {built ? (
                <a className="btn primary" href={CLAUDE} target="_blank" rel="noopener noreferrer" onClick={copy} title="Copies the prompt and opens Claude in a new tab">
                  <Icon name="external" /> Copy and open Claude
                </a>
              ) : (
                <button className="btn primary" disabled>Copy and open Claude</button>
              )}
            </span>
          </>
        ) : (
          <>
            <span className="row">
              <button className="btn ghost" onClick={() => setStep(1)}>Back</button>
              <button className="btn ghost" disabled={!built} onClick={() => copyText(built!.prompt).then(() => d.toast('Prompt copied again'))}>Copy prompt again</button>
            </span>
            <button className="btn primary" disabled={!parsed.length} onClick={apply}>
              {complete ? 'Filing…' : `Put ${parsed.length || ''} ${fix ? 'report' : 'draft'}${parsed.length === 1 ? '' : 's'} in${chunk + 1 < chunks.length ? ' and continue' : ''}`}
            </button>
          </>
        )
      }
    >
      {step === 1 ? (
        <>
          {fix && (
            <p className="muted small">
              These drafts are outside {ruleSummary(setup, true)}. The prompt asks Claude to bring each into range while keeping your wording; where one is short it adds substance from your notes, never padding.
            </p>
          )}
          {!single && (
            <div>
              <div className="spread">
                <h3>{fix ? 'Reports to fix' : 'Pupils to draft'}</h3>
                <span className="row small">
                  {!fix && <button className="btn ghost sm" onClick={() => setPicked(new Set(candidates.filter((r) => !r.text.trim()).map((r) => r.id)))}>Unwritten only</button>}
                  <button className="btn ghost sm" onClick={() => setPicked(new Set(candidates.map((r) => r.id)))}>All</button>
                </span>
              </div>
              <div className="row" style={{ marginTop: 6 }}>
                {candidates.map((r) => {
                  const on = picked.has(r.id);
                  return (
                    <button key={r.id} className={`pill ${on ? 'ok' : ''}`} style={{ border: 0, cursor: 'pointer' }}
                      onClick={() => { const n = new Set(picked); on ? n.delete(r.id) : n.add(r.id); setPicked(n); setChunk(0); }}>
                      {fullName(d.pupilMap.get(r.pupilId)!)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {!fix && (
            <>
              <p className="muted small">
                This cycle's settings go into the prompt: {ruleSummary(setup)}, {setup.paragraphs ? 'paragraphs allowed' : 'one paragraph'}, {setup.target === 'off' ? 'no target' : setup.target === 'required' ? 'a target required' : 'a target asked for'}{setup.guidance.trim() ? ', and your guidance for this round' : ''}. Grades are read through the school's attitude to learning descriptors.
              </p>
              <Field label={single ? 'What should change?' : 'Anything particular for this batch?'} hint="(optional)">
                <input type="text" value={instruction} onChange={(e) => setInstruction(e.target.value)}
                  placeholder={single ? 'e.g. Say less about the test and more about the debate' : 'e.g. This set had a difficult term after the trip was cancelled'} />
              </Field>
            </>
          )}
          {leaks.length ? (
            <div className="callout error">
              <b>Check before copying.</b> These look like names that were not replaced, probably because they were typed in lower case in a note: {leaks.join(', ')}. Correct the note, or add the word to the hidden list in Settings.
            </div>
          ) : (
            <div className="callout ok">
              <b>No pupil names in this prompt.</b> Names, teacher names and email addresses have been replaced with placeholders; the key stays on this device.
            </div>
          )}
          {strays.length > 0 && (
            <div className="callout warn spread">
              <span>
                Notes on {strays.map((s) => nameOf(s.r)).join(', ')} are filed under another pupil record with the same name, so they are not in this prompt.
              </span>
              <button className="btn sm" onClick={adopt}>Move them here</button>
            </div>
          )}
          {!fix && noNotes.length > 0 && (
            <div className="callout warn">
              {noNotesLine} Without notes a draft is shorter and comes back with a question for you; a quick note on each pupil first gives much better results.
            </div>
          )}
          <Field label="Prompt" hint="This is exactly what you will paste; read it if you wish.">
            <textarea className="promptbox" readOnly value={built?.prompt ?? 'Choose at least one pupil.'} />
          </Field>
        </>
      ) : (
        <>
          <Field label="Paste Claude's reply here" hint="It files itself once every pupil is found.">
            <textarea className="promptbox" autoFocus value={reply} onChange={(e) => setReply(e.target.value)} placeholder={'=== P01 ===\n…'} />
          </Field>
          {reply.trim() && (
            <div className={`callout ${missing.length ? 'warn' : 'ok'}`}>
              Found {parsed.length} of {now.length} reports.
              {missing.length > 0 && <> Missing: {missing.map((r) => fullName(d.pupilMap.get(r.pupilId)!)).join(', ')}.</>}
              {parsed.some((p) => p.query) && <> {parsed.filter((p) => p.query).length} came back with a question for you.</>}
            </div>
          )}
          {parsed.slice(0, 2).map((p) => (
            <div key={p.pupilId}>
              <div className="past-h"><b>{fullName(d.pupilMap.get(p.pupilId)!)}</b></div>
              <p className="past">{p.text}</p>
            </div>
          ))}
        </>
      )}
    </Dialog>
  );
}
