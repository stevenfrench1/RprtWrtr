// Files of past reports, dropped anywhere: read on this device and kept as
// examples of the teacher's writing, with nothing for the teacher to fill in.
import { db, uid } from '../db';
import type { Sample } from '../types';
import { readDocument } from './docs';
import { looksLikeProse, readSamples, sampleKey, textLines, type SampleDraft } from './samples';
import { tableSheet } from './segment';

export interface Learned {
  files: { source: string; batch: string; added: number; had: number }[];
  /** Files that are not past reports of the teacher's own, for the import screen. */
  toImport: File[];
  failed: string[];
}

/** Word, PDF and plain-text files: the ones that may hold reports written as prose. */
export const isProseFile = (name: string) => /\.(docx|docm|doc|pdf|txt|md)$/i.test(name);

const first = (s: string) => s.toLowerCase().split(' ')[0];

/** A subject most of the drafts agree on, for files that never say theirs. */
function commonSubject(drafts: { subject: string; kind: string }[]): string {
  const n = new Map<string, number>();
  for (const d of drafts) if (d.kind === 'subject' && d.subject) n.set(d.subject, (n.get(d.subject) ?? 0) + 1);
  const top = [...n].sort((a, b) => b[1] - a[1])[0];
  return top?.[0] ?? '';
}

export async function saveSamples(per: { source: string; drafts: SampleDraft[] }[]): Promise<Learned['files']> {
  const existing = await db.samples.toArray();
  const seen = new Set(existing.map((s) => sampleKey(s.text)));
  // Files that do not name their subject take the one the others share (all of them English, say).
  const fallback = commonSubject(per.flatMap((p) => p.drafts)) || commonSubject(existing);
  const out: Learned['files'] = [];
  const rows: Sample[] = [];
  for (const { source, drafts } of per) {
    const batch = uid();
    let had = 0;
    let added = 0;
    for (const d of drafts) {
      const key = sampleKey(d.text);
      if (seen.has(key)) {
        had++;
        continue;
      }
      seen.add(key);
      const subject = d.kind === 'subject' ? d.subject || fallback : '';
      // Keep one spelling of a subject: "English Literature" files sit with the rest of English.
      const same = subject && fallback && first(subject) === first(fallback) ? fallback : subject;
      rows.push({ ...d, subject: same, id: uid(), batch, addedAt: Date.now() + added });
      added++;
    }
    out.push({ source, batch, added, had });
  }
  if (rows.length) await db.samples.bulkAdd(rows);
  return out;
}

/** Read each file and keep the reports in it; anything that is not a set of the teacher's own reports is handed back. */
export async function learnFiles(files: File[], teacherName: string): Promise<Learned> {
  const per: { source: string; drafts: SampleDraft[] }[] = [];
  const toImport: File[] = [];
  const failed: string[] = [];
  for (const f of files) {
    try {
      let lines;
      if (/\.(txt|md)$/i.test(f.name)) {
        const text = await f.text();
        if (!looksLikeProse(text)) {
          toImport.push(f); // rows of data, not reports
          continue;
        }
        lines = textLines(text);
      } else {
        lines = await readDocument(f);
        if (tableSheet(lines, f.name)) {
          toImport.push(f); // a table with headings: the column matcher reads it better
          continue;
        }
      }
      const r = readSamples(lines, f.name, teacherName);
      if ('mixed' in r) {
        toImport.push(f); // several teachers' reports: these belong to pupils, not to your voice
        continue;
      }
      if (!r.samples.length) {
        failed.push(`No reports found in ${f.name}.`);
        continue;
      }
      per.push({ source: r.samples[0].source, drafts: r.samples });
    } catch (e) {
      failed.push(`Could not read ${f.name}: ${(e as Error).message}.`);
    }
  }
  return { files: await saveSamples(per), toImport, failed };
}

/** Reports pasted as text, one per paragraph. */
export async function learnText(text: string, source = 'Pasted reports') {
  const r = readSamples(textLines(text), source);
  if ('mixed' in r || !r.samples.length) return null;
  return (await saveSamples([{ source, drafts: r.samples }]))[0];
}
