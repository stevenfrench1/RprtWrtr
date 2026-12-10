import { reviewOf } from '../lib/brief';
import { compareGrade, hasGrades, scaleFor, subjectKey } from '../lib/progress';
import { KIND_LABEL, type Report } from '../types';
import { Change, useData, VerdictPill, type Data } from '../ui';

/** A report's text with the sentence it set as a target marked. */
export function WithTarget({ text, target }: { text: string; target: string }) {
  const at = target ? text.indexOf(target) : -1;
  if (at < 0) return <>{text}</>;
  return <>{text.slice(0, at)}<mark title="The target this report set">{target}</mark>{text.slice(at + target.length)}</>;
}

/** How a later report judged this one's target. */
export function FollowedUp({ d, report }: { d: Data; report: Report }) {
  const later = reviewOf(d, report);
  if (!later?.review) return null;
  return (
    <div className="followed">
      <span>Target followed up in {d.cycleMap.get(later.cycleId)?.name}:</span>
      <VerdictPill verdict={later.review.verdict} />
      {later.review.note && <span>{later.review.note}</span>}
    </div>
  );
}

const grade = (r: Report | undefined, key: string) =>
  r ? (Object.entries(r.grades).find(([k]) => k.trim().toLowerCase() === key)?.[1] ?? '').trim() : '';

/** Every grade a pupil has been given, subject by subject, across the cycles on record. */
export function GradeHistory({ pupilId }: { pupilId: string }) {
  const d = useData();
  const reports = d.reports.filter((r) => r.pupilId === pupilId && hasGrades(r) && d.cycleMap.has(r.cycleId));
  if (!reports.length) return null;
  const cycles = [...new Set(reports.map((r) => r.cycleId))]
    .map((id) => d.cycleMap.get(id)!)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-6);
  const strands = new Map<string, { label: string; order: string; byCycle: Map<string, Report>; keys: Map<string, string> }>();
  // My own report first, so it wins where a colleague's covers the same cycle.
  for (const r of [...reports].sort((a, b) => Number(b.mine) - Number(a.mine))) {
    const id = `${r.kind}|${r.kind === 'subject' ? subjectKey(r.subject) : ''}`;
    const label = r.kind === 'subject' ? r.subject || 'Subject' : KIND_LABEL[r.kind];
    const s = strands.get(id) ?? { label, order: `${r.kind === 'subject' ? 0 : 1}${label.toLowerCase()}`, byCycle: new Map(), keys: new Map() };
    if (!s.byCycle.has(r.cycleId)) s.byCycle.set(r.cycleId, r);
    for (const [k, v] of Object.entries(r.grades)) if (v?.trim() && !s.keys.has(k.trim().toLowerCase())) s.keys.set(k.trim().toLowerCase(), k.trim());
    strands.set(id, s);
  }
  const rows = [...strands.values()]
    .sort((a, b) => a.order.localeCompare(b.order))
    .flatMap((s) => [...s.keys].map(([key, name]) => ({ s, key, name })));
  return (
    <div className="tablewrap">
      <table className="gradegrid ptable">
        <thead>
          <tr><th />{cycles.map((c) => <th key={c.id} className="cyc">{c.name.replace(/\s*\(demo\)/, '')}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map(({ s, key, name }) => {
            let prior = '';
            return (
              <tr key={`${s.label}|${key}`}>
                <td><b style={{ fontWeight: 600 }}>{s.label}</b> <span className="muted">{name}</span></td>
                {cycles.map((c) => {
                  const v = grade(s.byCycle.get(c.id), key);
                  const before = prior;
                  if (v) prior = v;
                  return (
                    <td key={c.id}>
                      {v || <span className="muted">–</span>}
                      {v && before && <Change dir={compareGrade(v, before, scaleFor(d.settings.gradeScales, name))} before={before} />}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
