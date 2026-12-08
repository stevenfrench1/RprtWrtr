import { db } from '../db';
import { assumeIfUnset, guessGender, pronounState } from '../lib/names';
import { fullName, type Gender, type Pupil } from '../types';
import { byName, Dialog, useData } from '../ui';

const WORD: Record<Gender, string> = { m: 'he', f: 'she', x: 'they' };

export const setPronouns = (p: Pupil, gender: Gender) => db.pupils.update(p.id, { gender, genderSrc: 'confirmed' });

/** Why a pupil's pronouns need the teacher's eye, in a few words. */
export function pronounReason(p: Pupil): string {
  const s = pronounState(p);
  if (s === 'assumed') return 'assumed from the name';
  if (s === 'unset') return guessGender(p.forename, p.preferred).basis === 'ambiguous' ? 'name is used for boys and girls' : 'name not recognised';
  return '';
}

/** he / she / they buttons. A dashed outline marks an assumption; nothing selected means not set. */
export function PronounControl({ pupil, label = true }: { pupil: Pupil; label?: boolean }) {
  const s = pronounState(pupil);
  return (
    <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
      <span className={`seg pron ${s}`} role="group" aria-label={`Pronouns for ${fullName(pupil)}`}>
        {(['m', 'f', 'x'] as Gender[]).map((g) => (
          <button key={g} className={s !== 'unset' && pupil.gender === g ? 'on' : ''} aria-pressed={s !== 'unset' && pupil.gender === g}
            title={s === 'assumed' && pupil.gender === g ? 'Assumed from the name; click to confirm' : ''} onClick={() => setPronouns(pupil, g)}>
            {WORD[g]}
          </button>
        ))}
      </span>
      {label && s === 'assumed' && <span className="pill info">assumed</span>}
      {label && s === 'unset' && <span className="pill warn">choose</span>}
    </span>
  );
}

export function PronounReview({ onClose }: { onClose: () => void }) {
  const d = useData();
  const open = d.pupils.filter((p) => pronounState(p) !== 'confirmed').sort(byName);
  const unset = open.filter((p) => pronounState(p) === 'unset');
  const assumed = open.filter((p) => pronounState(p) === 'assumed');
  const guessable = unset.filter((p) => guessGender(p.forename, p.preferred).basis === 'assumed');
  return (
    <Dialog title="Check pronouns" onClose={onClose}
      footer={<>
        <span className="muted small">{open.length ? `${unset.length} to choose · ${assumed.length} assumed` : 'All confirmed'}</span>
        <span className="row">
          {guessable.length > 0 && (
            <button className="btn" onClick={() => db.pupils.bulkPut(guessable.map((p) => { const c = { ...p }; assumeIfUnset(c); return c; }))}>
              Assume from names for {guessable.length}
            </button>
          )}
          {assumed.length > 0 && (
            <button className="btn" onClick={() => db.pupils.bulkPut(assumed.map((p) => ({ ...p, genderSrc: 'confirmed' as const })))}>
              Confirm all {assumed.length} assumed
            </button>
          )}
          <button className="btn primary" onClick={onClose}>Done</button>
        </span>
      </>}>
      <p className="muted small">
        Where a class list carries no gender, the app assumes he or she from the forename when the name is clear-cut, and leaves the rest for you. A name is only a guess at a person, so read down the assumed list before confirming it; anything you set here is never overwritten by a later guess.
      </p>
      {!open.length && <div className="callout ok">Every pupil's pronouns are confirmed.</div>}
      {unset.length > 0 && <h3>Needs your decision</h3>}
      {unset.map((p) => <ReviewRow key={p.id} p={p} />)}
      {assumed.length > 0 && <h3>Assumed from the name</h3>}
      {assumed.map((p) => <ReviewRow key={p.id} p={p} />)}
    </Dialog>
  );
}

function ReviewRow({ p }: { p: Pupil }) {
  return (
    <div className="spread" style={{ borderBottom: '1px solid #efece6', paddingBottom: 8 }}>
      <span>
        <b style={{ fontWeight: 600 }}>{p.forename} {p.surname}</b>
        {p.preferred && p.preferred !== p.forename ? ` (${p.preferred})` : ''}
        <span className="muted small"> · {pronounReason(p)}</span>
      </span>
      <PronounControl pupil={p} label={false} />
    </div>
  );
}
