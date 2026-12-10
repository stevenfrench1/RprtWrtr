// Splits the text of a Word or PDF document into one report per pupil.
// Known pupils are the anchors; anything it is unsure of is flagged for the review screen.
import type { Kind, Pupil } from '../types';
import type { Line } from './docs';
import { autoMap, splitName, type Sheet } from './isams';
import { isForename } from './names';

export interface Segment {
  /** The name as it was found in the document ('' if none). */
  name: string;
  pupilId: string;
  forename: string;
  surname: string;
  kind: Kind | '';
  subject: string;
  author: string;
  text: string;
  grades: Record<string, string>;
  /** Why this one needs a look ('' if it does not). */
  unsure: string;
  /** Left unticked by default (a head's comment, say). */
  skip: boolean;
}

export const SUBJECTS = [
  'English Literature', 'English Language', 'English', 'Further Mathematics', 'Further Maths', 'Mathematics', 'Maths',
  'Combined Science', 'Science', 'Biology', 'Chemistry', 'Physics', 'Ancient History', 'History of Art', 'History', 'Geography',
  'French', 'Spanish', 'German', 'Latin', 'Classical Greek', 'Greek', 'Classical Civilisation', 'Classics', 'Mandarin', 'Italian',
  'Russian', 'Religious Studies', 'Religious Education', 'RS', 'RE', 'Divinity', 'Theology and Philosophy', 'Theology', 'Philosophy',
  'Art and Design', 'Art', 'Design and Technology', 'Design Technology', 'DT', 'Music', 'Drama', 'Theatre Studies',
  'Computer Science', 'Computing', 'ICT', 'Physical Education', 'PE', 'Games', 'Sport', 'PSHE', 'Economics', 'Business Studies',
  'Business', 'Politics', 'Psychology', 'Sociology', 'EPQ', 'Learning Support', 'Food Technology', 'Food and Nutrition',
  'Textiles', 'Photography', 'Dance', 'Media Studies', 'Citizenship', 'Wellbeing', 'Reasoning', 'Humanities',
];
const SUBJECT_RE = new RegExp(`^(${SUBJECTS.join('|')})(?:\\s*(?:[-–—:|,]|\\()\\s*(.{2,40}?)\\)?)?$`, 'i');
const TITLE = /^(Mr|Mrs|Ms|Miss|Dr|Mx|Prof|Rev|Fr|Sir)\b\.?/;
const TUTOR_RE = /^((form\s+)?tutor|form|pastoral)(['’]s)?(\s+(report|comments?|summary))?$/i;
const HOUSE_RE = /^(house\s?master|house\s?mistress|house\s?parent|hsm|house)(['’]s)?(\s+(report|comments?|summary))?$/i;
const HEAD_RE = /^(head\s?master|head\s?mistress|head|principal|head of (year|section|school|sixth form))(['’]s)?(\s+(report|comments?|summary))?$/i;
const LABEL_ONLY = /^(pupil|student|name|pupil name|student name|comments?|report|subject|teacher|grades?|effort|attainment)s?:?$/i;
const TERM_RE = /\b(Michaelmas|Lent|Trinity|Summer|Autumn|Spring|Advent|Easter|Christmas|Hilary)(?:\s+(?:Term|Half[- ]Term))?(?:\s+Reports?)?,?\s+(20\d\d(?:\s*[-/]\s*\d{2,4})?)/i;

interface Ref {
  name: string;
  pupilId: string;
  forename: string;
  surname: string;
}

const low = (s: string) => s.toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
const cap = (s: string) => (s === s.toUpperCase() && s.length > 1 ? s[0] + s.slice(1).toLowerCase() : s);

export function section(t: string): { kind: Kind; subject: string; author: string; skip: boolean } | null {
  const s = t.replace(/\s*:\s*$/, '').trim();
  if (s.length > 70 || !/^[A-Z]/.test(s)) return null;
  if (TUTOR_RE.test(s)) return { kind: 'tutor', subject: '', author: '', skip: false };
  if (HOUSE_RE.test(s)) return { kind: 'house', subject: '', author: '', skip: false };
  if (HEAD_RE.test(s)) return { kind: 'house', subject: '', author: '', skip: true };
  // "Year 9 History" and "History reports" are titles for a subject too.
  const m = s.replace(/^(year|yr)\s*\d+\s+/i, '').replace(/\s+reports?$/i, '').match(SUBJECT_RE);
  if (!m) return null;
  const rest = (m[2] ?? '').trim();
  const person = TITLE.test(rest) || /^([A-Z][\w'’.-]*\s?){1,3}$/.test(rest);
  if (rest && !person && !/\d/.test(rest)) return null;
  return { kind: 'subject', subject: SUBJECTS.find((x) => x.toLowerCase() === m[1].toLowerCase()) ?? m[1], author: person && !/\d/.test(rest) ? rest : '', skip: false };
}

/** A whole document that is really a table with headings (name, comment and so on): read it as a spreadsheet. */
export function tableSheet(lines: Line[], name: string): Sheet | null {
  const rows = lines.filter((l) => l.cells && l.cells.length >= 2).map((l) => l.cells!);
  if (rows.length < 2 || rows.length < lines.length * 0.6) return null;
  const got = Object.values(autoMap(rows[0]));
  const named = got.includes('fullName') || (got.includes('forename') && got.includes('surname'));
  if (!named || !got.includes('comment')) return null;
  const headers = rows[0].map((h, i) => h || `Column ${i + 1}`);
  return { name, headers, rows: rows.slice(1).map((r) => headers.map((_, i) => r[i] ?? '')) };
}

export function segment(lines: Line[], pupils: Pupil[], hint = ''): { segments: Segment[]; cycle: string } {
  const forms = new Map<string, Pupil>();
  const firsts = new Map<string, Pupil[]>();
  for (const p of pupils) {
    for (const f of new Set([p.forename, p.preferred].filter(Boolean))) {
      for (const k of [`${f} ${p.surname}`, `${p.surname} ${f}`, `${p.surname}, ${f}`]) forms.set(low(k), p);
      firsts.set(f, [...(firsts.get(f) ?? []), p]);
    }
  }
  const refOf = (p: Pupil): Ref => ({ name: `${p.preferred || p.forename} ${p.surname}`, pupilId: p.id, forename: p.forename, surname: p.surname });
  const known = (s: string): Pupil | undefined => {
    const k = low(s);
    if (forms.has(k)) return forms.get(k);
    const w = k.replace(',', ' ').split(' ').filter(Boolean);
    if (w.length < 3 || w.length > 5) return undefined;
    // Middle names: try the first and last words, and "Surname, Forename Middle".
    return forms.get(`${w[0]} ${w[w.length - 1]}`) ?? forms.get(`${w[0]} ${w[1]}`);
  };
  const tidyName = (s: string) =>
    s
      .replace(/\s*\([^)]*\)/g, '')
      .replace(/\s*[,;]?\s*\b(year|yr|form|set|class)\s+\w+\s*$/i, '')
      .replace(/\s+\d{1,2}[A-Za-z]{0,3}\d?\s*$/, '')
      .replace(/\s+\d{3,}\s*$/, '')
      .replace(/[.:;,\s]+$/, '')
      .trim();
  const WORD = /^[A-Z][A-Za-z'’-]*$/;
  const fresh = (s: string, labelled: boolean): Ref | null => {
    const words = s.replace(',', ' ').split(/\s+/).filter(Boolean);
    if (words.length < 2 || words.length > 4 || !words.every((w) => WORD.test(w)) || section(s)) return null;
    const n = splitName(s.includes(',') ? s : words.map(cap).join(' '));
    if (!labelled && !isForename(n.forename) && !(s.includes(',') && isForename(cap(n.forename)))) return null;
    const forename = cap(n.forename);
    const surname = n.surname.split(' ').map(cap).join(' ');
    if (!forename || !surname) return null;
    return { name: `${forename} ${surname}`, pupilId: '', forename, surname };
  };
  /** Is this line a pupil's name, perhaps with the report following on the same line? */
  const nameLine = (t: string): { ref: Ref; rest: string } | null => {
    let s = t;
    const lab = s.match(/^(?:pupil|student|child|full)?\s*(?:name)?\s*[:–-]\s*/i);
    const labelled = !!lab && /^(pupil|student|child|full|name)/i.test(s);
    if (labelled) s = s.slice(lab![0].length);
    const tries: [string, string][] = [];
    const sep = s.match(/^(.{3,50}?)\s*(?::|\s[–—-]\s)\s*(.*)$/);
    if (sep) tries.push([sep[1], sep[2]]);
    if (s.length <= 60) tries.push([s, '']);
    for (const [head, rest] of tries) {
      const h = tidyName(head);
      const p = known(h);
      if (p) return { ref: refOf(p), rest };
    }
    for (const [head, rest] of tries) {
      if (/[.!?]$/.test(head)) continue;
      const r = fresh(tidyName(head), labelled);
      if (r) return { ref: r, rest };
    }
    return null;
  };

  const plain = (x: string) => ` ${low(x).replace(/[^a-z]+/g, ' ').trim()} `;
  const hinted = hint ? pupils.find((p) => [p.preferred, p.forename].some((f) => f && plain(hint).includes(plain(`${f} ${p.surname}`)))) : undefined;

  const out: Segment[] = [];
  const loose: { text: string; kind: Kind | ''; subject: string; author: string }[] = [];
  let cycle = '';
  let pupil: Ref | null = null;
  let seg: Segment | null = null;
  let seenPupil = false;
  let subjectFirst = false;
  let doc: { kind: Kind | ''; subject: string; author: string } = { kind: '', subject: '', author: '' };
  const make = (kind: Kind | '', subject: string, author: string, skip = false): Segment => ({
    name: pupil?.name ?? '', pupilId: pupil?.pupilId ?? '', forename: pupil?.forename ?? '', surname: pupil?.surname ?? '',
    kind, subject, author, text: '', grades: {}, unsure: '', skip,
  });
  const push = () => {
    if (seg && (seg.text.trim() || Object.keys(seg.grades).length)) out.push(seg);
    seg = null;
  };
  const need = () => (seg ??= make(doc.kind, doc.subject, doc.author));
  const addText = (t: string) => {
    if (!t) return;
    if (!seg && !pupil) return void loose.push({ text: t, ...doc });
    const s = need();
    s.text += (s.text ? '\n\n' : '') + t;
  };
  const enter = (s: NonNullable<ReturnType<typeof section>>) => {
    if (!seenPupil) subjectFirst = true;
    push();
    if (subjectFirst) {
      doc = { kind: s.kind, subject: s.subject, author: s.author };
      pupil = null;
    } else seg = make(s.kind, s.subject, s.author, s.skip);
  };

  // Table rows: "Label | value" becomes a labelled line; other rows are read cell by cell.
  const flat: Line[] = [];
  for (const l of lines) {
    const c = (l.cells ?? []).filter(Boolean);
    if (!l.cells) flat.push(l);
    else if (c.length === 2 && c[0].length <= 30 && !/[.!?]$/.test(c[0])) flat.push({ text: `${c[0].replace(/\s*:$/, '')}: ${c[1]}` });
    else for (const x of c) flat.push({ text: x });
  }

  for (const line of flat) {
    const t = line.text.trim();
    if (!t || LABEL_ONLY.test(t)) continue;
    if (!cycle && t.length < 120) {
      const m = t.match(TERM_RE);
      if (m) cycle = `${cap(m[1])} ${m[2].replace(/\s+/g, '')}`;
    }
    const n = nameLine(t);
    if (n) {
      push();
      pupil = n.ref;
      seenPupil = true;
      const s = n.rest ? section(n.rest) : null;
      seg = s ? make(s.kind, s.subject, s.author) : make(doc.kind, doc.subject, doc.author);
      if (!s && n.rest.length >= 25) seg.text = n.rest;
      continue;
    }
    const s = section(t);
    if (s) {
      enter(s);
      continue;
    }
    const m = t.match(/^([A-Za-z][A-Za-z '’/&]{1,28}?)\s*:\s*(.*)$/);
    if (m) {
      const label = m[1].toLowerCase();
      const value = m[2].trim();
      if (label === 'subject' && value && value.length <= 50) {
        enter(section(value) ?? { kind: 'subject', subject: value, author: '', skip: false });
        continue;
      }
      if (/^(teacher|written by|author|staff|set teacher|subject teacher|tutor|form tutor|house\s?master|house\s?mistress)$/.test(label) && value.length <= 40) {
        if (seg) seg.author = value;
        else doc = { ...doc, author: value };
        continue;
      }
      if (/^(term|cycle|report cycle|reporting period)$/.test(label)) {
        if (value) cycle = value;
        continue;
      }
      if (/^(class|set|form|year|year group|house|date|dob|date of birth|school id|id|candidate number|attendance|absences|lates)$/.test(label)) continue;
      if (/^(comments?|report|remarks|teacher comments?|teacher's comments?|tutor comments?|general comments?)$/.test(label)) {
        addText(value);
        continue;
      }
      if (value && value.length <= 14 && (seg || pupil)) {
        need().grades[m[1].trim()] = value;
        continue;
      }
    }
    addText(t);
  }
  push();

  // The document names one pupil in its file name and nowhere else.
  if (hinted) for (const s of out) if (!s.name) Object.assign(s, refOf(hinted));

  // Paragraphs with no name above them: go by the first pupil each one mentions.
  let last: Segment | null = null;
  for (const l of loose) {
    if (l.text.length < 60) {
      last = null;
      continue;
    }
    const found: { at: number; p: Pupil; shared: boolean }[] = [];
    for (const [f, ps] of firsts) {
      const m = new RegExp(`\\b${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).exec(l.text);
      if (!m) continue;
      const bySurname = ps.find((p) => p.surname && new RegExp(`\\b${p.surname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(l.text));
      found.push({ at: m.index, p: bySurname ?? ps[0], shared: ps.length > 1 && !bySurname });
    }
    found.sort((a, b) => a.at - b.at);
    const hit = found[0];
    if (!hit && hinted && last && last.kind === l.kind && last.subject === l.subject) {
      last.text += '\n\n' + l.text; // a second paragraph of the same report
      continue;
    }
    const ref: Ref = hit ? refOf(hit.p) : hinted ? refOf(hinted) : { name: '', pupilId: '', forename: '', surname: '' };
    if (last && hit && last.pupilId === ref.pupilId && last.kind === l.kind && last.subject === l.subject) {
      last.text += '\n\n' + l.text;
      continue;
    }
    const others = new Set(found.map((f) => f.p.id)).size > 1;
    last = {
      ...ref, kind: l.kind, subject: l.subject, author: l.author, text: l.text, grades: {}, skip: false,
      unsure: !ref.pupilId ? 'No pupil recognised' : hit?.shared ? 'Two pupils share this name' : others ? 'Mentions more than one pupil' : hit ? 'Matched by the name in the text' : '',
    };
    out.push(last);
  }
  for (const s of out) {
    if (!s.unsure && !s.name) s.unsure = 'No pupil recognised';
    else if (!s.unsure && !s.pupilId) s.unsure = 'Not a pupil on file';
  }
  return { segments: out, cycle };
}
