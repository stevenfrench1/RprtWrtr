import { useState } from 'react';
import { db } from '../db';
import { lastClosed, termNotes } from '../lib/close';
import { fullName } from '../types';
import { byName, Commit, Icon, useData } from '../ui';

export function NotesPage() {
  const d = useData();
  const [q, setQ] = useState('');
  const [groupId, setGroupId] = useState('');
  const group = d.groupMap.get(groupId);
  // Once a cycle is closed, its notes are archived with it; this term's are shown unless all are asked for.
  const closed = lastClosed(d.cycles);
  const [all, setAll] = useState(false);
  const pool = closed && !all ? termNotes(d.notes, d.cycles) : d.notes;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const notes = pool
    .filter((n) => d.pupilMap.has(n.pupilId) && (!group || group.pupilIds.includes(n.pupilId)))
    .filter((n) => words.every((w) => `${n.text} ${fullName(d.pupilMap.get(n.pupilId)!)}`.toLowerCase().includes(w)))
    .sort((a, b) => b.date.localeCompare(a.date));
  const scope = (group ? d.pupils.filter((p) => group.pupilIds.includes(p.id)) : d.pupils).slice().sort(byName);
  const without = scope.filter((p) => !pool.some((n) => n.pupilId === p.id));

  return (
    <div className="page">
      <header>
        <div className="spread">
          <h1>Notes</h1>
          <button className="btn primary" onClick={() => d.quickNote()}><Icon name="plus" /> Quick note <kbd>N</kbd></button>
        </div>
        <p>A line jotted in the week it happened is worth a paragraph of recollection in December. Notes feed straight into drafts.</p>
      </header>
      <div className="row" style={{ marginBottom: 14 }}>
        <input type="search" className="grow" placeholder="Search notes or pupils" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
          <option value="">All sets</option>
          {d.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
        {closed && (
          <select aria-label="Which notes" value={all ? 'all' : 'term'} onChange={(e) => setAll(e.target.value === 'all')}>
            <option value="term">Since {closed.name} closed</option>
            <option value="all">All notes, including archived</option>
          </select>
        )}
      </div>
      {without.length > 0 && scope.length > 0 && (
        <div className="callout warn" style={{ marginBottom: 14 }}>
          <b>{without.length} pupil{without.length === 1 ? ' has' : 's have'} no notes {closed && !all ? 'this term' : 'yet'}:</b>{' '}
          {without.slice(0, 14).map((p, i) => (
            <span key={p.id}>{i > 0 && ', '}<a href="#" onClick={(e) => { e.preventDefault(); d.quickNote(p.id); }}>{fullName(p)}</a></span>
          ))}
          {without.length > 14 && ` and ${without.length - 14} more`}
        </div>
      )}
      {notes.length ? (
        <div className="tablewrap">
          <table>
            <thead><tr><th>Date</th><th>Pupil</th><th>Note</th><th>Context</th><th /></tr></thead>
            <tbody>
              {notes.map((n) => (
                <tr key={n.id}>
                  <td className="muted" style={{ whiteSpace: 'nowrap' }}>{new Date(n.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</td>
                  <td style={{ whiteSpace: 'nowrap' }}><b style={{ fontWeight: 600 }}>{fullName(d.pupilMap.get(n.pupilId)!)}</b></td>
                  <td style={{ width: '60%' }}><Commit area rows={1} value={n.text} onCommit={(v) => db.notes.update(n.id, { text: v })} style={{ border: 0, padding: 0, background: 'none', resize: 'none' }} /></td>
                  <td className="muted small">{n.context || 'General'}</td>
                  <td><button className="btn ghost sm" aria-label="Delete note" onClick={() => db.notes.delete(n.id)}><Icon name="trash" size={14} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty card"><h2>No notes{q || group ? ' match' : closed && !all && d.notes.length ? ' this term yet' : ' yet'}</h2><p>Press <kbd>N</kbd> on any screen, type a name and a sentence, and it is filed.</p></div>
      )}
    </div>
  );
}
