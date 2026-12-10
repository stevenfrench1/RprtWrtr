import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type Cycle, type Sample } from '../types';
import type { Data } from '../ui';
import { myWriting, pastNotes } from './brief';
import { docxLines, type Line } from './docs';
import { buildPrompt } from './prompt';
import { deName, findName, fromFileName, looksLikeProse, mainSubject, pairKey, pairNotes, readNotes, readSamples, termOf, textLines } from './samples';
import { fingerprint, neutraliseName, pickExemplars, recurringPhrases, usualLength, type Writing } from './voice';

// Invented reports in the shape teachers keep them: one paragraph per pupil, first name only, no headings.
const REPORTS = [
  'Tamsin has an excellent approach to all lessons and is clearly committed to learning. She is secure in commenting on the use of language and is working towards analysing structure. Tamsin is a pleasure to teach.',
  'I am very pleased with Ravi’s approach to English this term. He is secure in retrieving information from texts and is working towards explaining the effect of language. He is a pleasure to teach.',
  'Although quiet, Gwilym is consistently engaged in English lessons and is secure in inferring from texts. Gwilym is working towards developing his paragraph structure. He is a pleasure to teach.',
  'An absolute pleasure to teach, Oluwaseun is secure in explaining the use of language and is working towards commenting on the overall effect of texts on readers.',
  'There is no doubt that Ines has potential in English; she is working towards using quotation and is secure in inferring meaning. Ines would benefit from contributing more often in class.',
  'Quiet but capable, Bartek’s approach to date has been pleasing. He is secure in structuring his work and is working towards a more precise evaluation of authorial craft at A-level and AO4.',
];

const docx = (paras: string[]) =>
  zipSync({
    'word/document.xml': strToU8(`<w:document><w:body>${paras.map((p) => `<w:p><w:r><w:t xml:space="preserve">${p}</w:t></w:r></w:p>`).join('')}<w:sectPr/></w:body></w:document>`),
  });

const L = (...t: string[]): Line[] => t.map((text) => ({ text }));

describe('finding the pupil a past report is about', () => {
  it('finds the name wherever the report puts it', () => {
    expect(REPORTS.map(findName)).toEqual(['Tamsin', 'Ravi', 'Gwilym', 'Oluwaseun', 'Ines', 'Bartek']);
  });
  it('finds nothing in a report that names nobody', () => {
    expect(findName('He has worked hard in English and Literature this term. However, he must focus.')).toBe('');
  });
});

describe('reading a file name', () => {
  it('takes the year group, date and kind', () => {
    expect(fromFileName('2nd Form Reports Dec 2023.docx')).toMatchObject({ name: '2nd Form Reports Dec 2023', level: '2nd Form', date: '2023-12-01', kind: '' });
    expect(fromFileName('L6th_Short_Reports_Dec_2023_-_SF.docx')).toMatchObject({ level: 'L6th', date: '2023-12-01' });
    expect(fromFileName('4th Form Reports Dec 23.docx').date).toBe('2023-12-01');
    expect(fromFileName('Year 9 History Michaelmas 2024.pdf')).toMatchObject({ level: 'Year 9', subject: 'History', date: '2024-12-01' });
    expect(fromFileName('Tutor reports Lent 25.pdf')).toMatchObject({ kind: 'tutor', date: '2025-03-01' });
  });
  it('picks the subject most reports mention', () => {
    expect(mainSubject(REPORTS)).toBe('English');
    expect(mainSubject(['A good term.', 'Works hard.'])).toBe('');
  });
});

describe('reading past reports for their style', () => {
  it('reads a Word file of paragraphs as one report each, with nothing to ask', () => {
    const r = readSamples(docxLines(docx(REPORTS)), '3rd Form Reports Dec 2023.docx');
    if ('mixed' in r) throw new Error('read as mixed');
    expect(r.samples.map((s) => s.name)).toEqual(['Tamsin', 'Ravi', 'Gwilym', 'Oluwaseun', 'Ines', 'Bartek']);
    expect(r.samples[0]).toMatchObject({ source: '3rd Form Reports Dec 2023', kind: 'subject', subject: 'English', level: '3rd Form', date: '2023-12-01' });
  });
  it('joins a second paragraph that names nobody new to the report before it', () => {
    const r = readSamples(L(REPORTS[0], 'Her essay on the poetry unit was the best in the set and showed real independence of thought.', REPORTS[1]), 'x.docx');
    if ('mixed' in r) throw new Error('read as mixed');
    expect(r.samples.map((s) => s.name)).toEqual(['Tamsin', 'Ravi']);
    expect(r.samples[0].text).toContain('\n\nHer essay');
  });
  it('uses name headings and section headings where a document has them', () => {
    const r = readSamples(L('Henrietta Blythe', 'Geography', REPORTS[0].replaceAll('Tamsin', 'Henrietta'), 'Tutor Report', 'A steady and cheerful term in the form, with a real contribution to the charity week and the house play.'), 'Reports.docx');
    if ('mixed' in r) throw new Error('read as mixed');
    expect(r.samples.map((s) => [s.name, s.kind, s.subject])).toEqual([['Henrietta', 'subject', 'Geography'], ['Henrietta', 'tutor', '']]);
  });
  it('leaves out headings, labels and grades', () => {
    const r = readSamples(L('English Reports', 'December 2023', 'Effort: 2', REPORTS[2]), 'x.docx');
    if ('mixed' in r) throw new Error('read as mixed');
    expect(r.samples).toHaveLength(1);
  });
  it('does not take other teachers’ reports as your voice', () => {
    const doc = L('History', 'Teacher: Mr S French', REPORTS[0], 'Mathematics', 'Teacher: Mrs A Okafor', REPORTS[1]);
    expect(readSamples(doc, 'Full report.pdf')).toEqual({ mixed: ['Mr S French', 'Mrs A Okafor'] });
    const mine = readSamples(doc, 'Full report.pdf', 'S French');
    if ('mixed' in mine) throw new Error('read as mixed');
    expect(mine.samples.map((s) => s.name)).toEqual(['Tamsin']);
  });
  it('reads pasted or plain-text reports, one per paragraph or per line', () => {
    expect(textLines(`${REPORTS[0]}\n\n${REPORTS[1]}`)).toHaveLength(2);
    expect(textLines(`${REPORTS[0]}\n${REPORTS[1]}\n${REPORTS[2]}`)).toHaveLength(3);
    expect(looksLikeProse(REPORTS.join('\n\n'))).toBe(true);
    expect(looksLikeProse('School ID\tForename\tSurname\n123\tAda\tLovelace')).toBe(false);
  });
});

describe('learning the style', () => {
  const writing: Writing[] = REPORTS.map((t, i) => {
    const text = neutraliseName(t, findName(t));
    return { id: String(i), raw: text, text, kind: 'subject', subject: 'English', date: '2023-12-01', group: i < 3 ? 'a' : 'b' };
  });
  it('swaps the pupil’s name out of every report', () => {
    expect(writing.every((w) => w.text.includes('{{NAME}}') && !/Tamsin|Ravi|Gwilym|Oluwaseun|Ines|Bartek/.test(w.text))).toBe(true);
  });
  it('finds the phrases the teacher keeps returning to', () => {
    const got = recurringPhrases(writing).map((p) => p.phrase);
    expect(got).toContain('is working towards');
    expect(got).toContain('is secure in');
    expect(got.filter((p) => p.endsWith('pleasure to teach'))).toHaveLength(1); // one habit, listed once
  });
  it('measures openings, first person and endings', () => {
    const lines = fingerprint(writing).join('\n');
    expect(lines).toMatch(/17% of reports open with the pupil's first name/);
    expect(lines).toMatch(/About 17% of reports speak in the first person/);
    expect(lines).toMatch(/50% of reports end with "… is a pleasure to teach"/);
  });
  it('knows the usual length and picks examples from several files', () => {
    expect(usualLength(writing, 'subject', 'chars')).toBeGreaterThan(150);
    const picked = pickExemplars(writing, 'subject', 'English', 200, 4);
    expect(new Set(picked.map((w) => w.group))).toEqual(new Set(['a', 'b']));
  });
  it('writes the style into the prompt, without any pupil names', () => {
    const usual = usualLength(writing, 'subject', 'chars');
    const { prompt, masker } = buildPrompt({
      kind: 'subject', subject: 'English', cycleName: 'Michaelmas 2026', limit: { unit: 'chars', max: 900 },
      voice: DEFAULT_SETTINGS.voice, fingerprint: fingerprint(writing), habits: recurringPhrases(writing).map((p) => p.phrase),
      exemplars: pickExemplars(writing, 'subject', 'English', usual).map((w) => ({ text: w.raw })), lessons: [], briefs: [], everyone: [], hideWords: '',
    });
    expect(prompt).toContain('"is secure in"');
    // The first law: within 10% of the hard limit, whatever the teacher's usual length.
    expect(prompt).toContain('Each report must be between 828 and 882 characters');
    expect(prompt).not.toContain('usual length');
    expect(prompt).toContain('apart from the recurring phrases of mine');
    expect(prompt).not.toMatch(/Tamsin|Ravi|Gwilym|Oluwaseun|Ines|Bartek/);
    expect(masker.leaks()).toEqual([]);
  });
  it('asks for within 10% of the hard limit, not the cycle’s minimum or a shorter habit', () => {
    const { prompt } = buildPrompt({
      kind: 'subject', subject: 'English', cycleName: 'Michaelmas 2026', limit: { unit: 'chars', min: 600, max: 850, hard: 900 },
      voice: DEFAULT_SETTINGS.voice, fingerprint: [], exemplars: [], lessons: [], briefs: [], everyone: [], hideWords: '',
    });
    expect(prompt).toContain('Each report must be between 828 and 882 characters including spaces');
    expect(prompt).toContain('a report under 810 characters cannot go home');
    expect(prompt).toContain('more than 900');
  });
});

describe('notes beside past reports', () => {
  const row = (...cells: string[]): Line => ({ text: cells.join(' '), cells });
  const reports = L(
    'Frederick Pargeter',
    'Freddie has written with growing confidence this term; his essay on the war poets was the best in the set, and Hephzibah said as much in the class discussion.',
    'Hephzibah Oduya',
    'Hephzibah is a careful reader who notices what others miss. She should now trust her own interpretations and say more in discussion, where her ideas would help the whole group.',
    'Wenceslas Crabbe',
    'Wenceslas brings energy to every lesson and is first to volunteer an answer. His spelling still slips under time pressure, and his next step is to check his work before handing it in.',
  );
  const notes = [
    row('Freddie', 'War poets essay best in set. Told Freddy to plan before writing.'),
    row('Hephzibah', 'Careful reader; quiet in discussion. Sits with Wenceslas.'),
    row('Wenceslas', 'Volunteers first. Spelling slips under time; check work.'),
  ];
  let n = 0;
  const keep = (drafts: Omit<Sample, 'id' | 'batch' | 'addedAt'>[], batch: string): Sample[] => drafts.map((x) => ({ ...x, id: `s${n++}`, batch, addedAt: 0 }));
  const read = readSamples(reports, 'Y9 Dec-2425.docx');
  if ('mixed' in read) throw new Error('read as mixed');
  const samples = [...keep(read.samples, 'a'), ...keep(readNotes(notes, 'Y9 Dec-2425 Notes.docx'), 'b')];

  it('keeps the name a report uses beside the one in its heading', () => {
    expect(read.samples.map((s) => [s.name, s.alias ?? ''])).toEqual([['Frederick', 'Freddie'], ['Hephzibah', ''], ['Wenceslas', '']]);
    expect(read.samples[0].date).toBe('2024-12-01');
  });
  it('reads a notes file as notes on each pupil, not as reports', () => {
    expect(samples.filter((s) => s.role === 'notes').map((s) => [s.name, s.source])).toEqual([['Freddie', 'Y9 Dec-2425 Notes'], ['Hephzibah', 'Y9 Dec-2425 Notes'], ['Wenceslas', 'Y9 Dec-2425 Notes']]);
    expect(pairKey('Y9 Dec-2425 Notes')).toBe(pairKey('Y9 Dec-2425'));
    expect(pairKey('Y9 Notes Dec 2425')).toBe(pairKey('Y9 Reports Dec 2425'));
  });
  it('pairs each report with its notes, with every name hidden', () => {
    const p = pairNotes(samples);
    expect(p.size).toBe(3);
    const freddie = samples.find((s) => s.name === 'Frederick')!;
    expect(p.get(freddie.id)!.lines).toEqual(['War poets essay best in set. Told {{NAME}} to plan before writing.']);
    const heph = samples.find((s) => s.name === 'Hephzibah' && !s.role)!;
    expect(p.get(heph.id)!.lines).toEqual(['Careful reader; quiet in discussion. Sits with {{OTHER}}.']);
  });
  it('leaves a report unpaired where the notes could be another pupil’s', () => {
    const s = (name: string, source: string, role?: 'notes'): Sample => ({ id: `${source}:${name}`, batch: source, source, text: `Notes on ${name}.`, name, kind: 'subject', subject: '', level: '', date: '', addedAt: 0, ...(role ? { role } : {}) });
    const p = pairNotes([s('Theodore', 'Set A'), s('Theodora', 'Set A'), s('Theo', 'Set A Notes', 'notes'), s('Ysolde', 'Set B'), s('Ysolde', 'Set C Notes', 'notes')]);
    expect(p.size).toBe(0);
  });
  it('hides other forms of the name without touching ordinary words', () => {
    expect(deName('Marking is careful. Mark reads widely, and Markus helps him.', ['Mark'])).toBe('Marking is careful. {{NAME}} reads widely, and {{NAME}} helps him.');
    expect(deName('Works well with Ysolde in May.', ['Mark'], ['Ysolde', 'May'])).toBe('Works well with {{OTHER}} in May.');
  });
  it('puts the notes into the prompt beside the report, and no names', () => {
    const d = { reports: [], samples, notes: [], cycles: [], pupilMap: new Map(), cycleMap: new Map() } as unknown as Data;
    const writing = myWriting(d);
    expect(writing).toHaveLength(3); // the notes are not writing to imitate
    expect(writing.filter((w) => w.notes?.length)).toHaveLength(3);
    const { prompt } = buildPrompt({
      kind: 'subject', subject: 'English', cycleName: 'Michaelmas 2026', limit: { unit: 'chars', max: 900 },
      voice: DEFAULT_SETTINGS.voice, fingerprint: [], exemplars: pickExemplars(writing, 'subject', 'English').map((w) => ({ text: w.raw, notes: w.notes })), lessons: [], briefs: [], everyone: [], hideWords: '',
    });
    expect(prompt).toContain('<my_notes>\n- War poets essay best in set. Told {{NAME}} to plan before writing.\n</my_notes>');
    expect(prompt).toContain('{{OTHER}} for any other pupil');
    expect(prompt).not.toMatch(/Frederick|Freddie|Freddy|Hephzibah|Wenceslas|Pargeter|Oduya|Crabbe/);
  });
});

describe('dates and year groups in file names', () => {
  it('reads an academic year written as one', () => {
    expect(fromFileName('Y9_Dec-2425.docx').date).toBe('2024-12-01');
    expect(fromFileName('L6 English June2425.docx')).toMatchObject({ level: 'L6', date: '2025-06-01' });
  });
});

describe('files of notes dropped into the app', () => {
  const cycle = (name: string, date: string, current = false): Cycle => ({ id: name, name, date, current, limits: {} as Cycle['limits'] });
  const now = cycle('Grade Sheet 2026 Autumn2', '2026-12-10', true);
  const cycles = [cycle('Summer 2026', '2026-07-01'), cycle('Grade Sheet 2026 Autumn1', '2026-10-20'), now];

  it('reads the month or term a file name gives, and nothing from a year alone', () => {
    expect(termOf('Y9 Dec-2425 Notes.docx')).toBe('2024-12-01');
    expect(termOf('Fifth Form notes Autumn 2026.docx')).toBe('2026-12-01');
    expect(termOf('Fifth Form notes 2026.docx')).toBe('');
    expect(termOf('5th Form Notes.docx')).toBe('');
  });
  it('files notes for the cycle being written on each pupil, and keeps older ones in My voice', () => {
    expect(pastNotes('5th Form Notes.docx', cycles)).toBe(false);
    expect(pastNotes('Fifth Form notes Dec 2026.docx', cycles)).toBe(false);
    expect(pastNotes('Fifth Form notes 2026.pdf', cycles)).toBe(false);
    expect(pastNotes('Y9 Dec-2425 Notes.docx', cycles)).toBe(true);
    expect(pastNotes('Notes Oct 2026.txt', cycles)).toBe(true);
  });
  it('goes by the newest cycle when none is marked current', () => {
    expect(pastNotes('Notes Sep 2026.docx', cycles.map((c) => ({ ...c, current: false })))).toBe(true);
    expect(pastNotes('Notes Nov 2026.docx', cycles.map((c) => ({ ...c, current: false })))).toBe(false);
  });
  it('with no earlier cycle, takes the cycle to have begun four months before it falls due', () => {
    expect(pastNotes('Y9 Dec-2425 Notes.docx', [now])).toBe(true);
    expect(pastNotes('Notes Nov 2026.docx', [now])).toBe(false);
  });
  it('keeps every notes file in My voice while there is no cycle to file it under', () => {
    expect(pastNotes('5th Form Notes.docx', [])).toBe(true);
  });
});
