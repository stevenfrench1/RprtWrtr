import { useState } from 'react';
import { AREAS, DESCRIPTORS, LEVEL_COLOUR, LEVELS, type Level } from '../lib/descriptors';
import { Dialog, Icon } from '../ui';

const NS: Level[] = [1, 2, 3, 4, 5];

/** The school's Attitude to Learning descriptors, laid out as on the school's own sheet. */
export function DescriptorsTable({ highlight }: { highlight?: { area?: string; level?: number } }) {
  return (
    <div className="tablewrap">
      <table className="atl">
        <thead>
          <tr>
            <th />
            {AREAS.map((a) => <th key={a.id} className={highlight?.area === a.id ? 'focus' : ''}>{a.title}</th>)}
          </tr>
        </thead>
        <tbody>
          {NS.map((n) => (
            <tr key={n} className={highlight?.level === n ? 'focus' : ''}>
              <th scope="row" style={{ background: LEVEL_COLOUR[n] }}>
                <span className="n">{n}</span>
                <span className="w">{LEVELS[n].word}</span>
              </th>
              {AREAS.map((a) => <td key={a.id}>{DESCRIPTORS[a.id][n]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A small button that opens the descriptors, for anywhere a 1 to 5 grade is shown. */
export function DescriptorsButton({ label = 'What the grades mean' }: { label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn ghost sm" onClick={() => setOpen(true)} title="The school's Attitude to Learning descriptors: what each grade from 1 to 5 means">
        <Icon name="info" size={13} /> {label}
      </button>
      {open && <DescriptorsDialog onClose={() => setOpen(false)} />}
    </>
  );
}

export function DescriptorsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Attitude to Learning descriptors" onClose={onClose} wide>
      <p className="muted small" style={{ margin: 0 }}>
        Every Behaviour, Participation, Preparation and Quality of Work grade means exactly what the descriptor says, and every draft is told so.
        Drafts frame them like this: <b>1</b> exemplary, <b>2</b> strong and positive, <b>3</b> sound with room for improvement (never a problem),
        <b> 4</b> needs work, with one concrete step, <b>5</b> a real concern, said honestly and kindly. For the Fifth Form, Attainment is the current GCSE grade (9 best).
      </p>
      <DescriptorsTable />
    </Dialog>
  );
}
