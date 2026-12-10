import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../types';
import { docxLines, type Line } from './docs';
import { buildPrompt } from './prompt';
import { findName, fromFileName, looksLikeProse, mainSubject, readSamples, textLines } from './samples';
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
      kind: 'subject', subject: 'English', cycleName: 'Michaelmas 2026', limit: { unit: 'chars', max: 900 }, usual,
      voice: DEFAULT_SETTINGS.voice, fingerprint: fingerprint(writing), habits: recurringPhrases(writing).map((p) => p.phrase),
      exemplars: pickExemplars(writing, 'subject', 'English', usual).map((w) => ({ text: w.raw })), lessons: [], briefs: [], everyone: [], hideWords: '',
    });
    expect(prompt).toContain('"is secure in"');
    expect(prompt).toContain(`Each report should be between ${Math.round(usual * 0.85)} and ${Math.round(usual * 1.15)} characters`);
    expect(prompt).toContain(`That is close to my usual length of about ${usual} characters`);
    expect(prompt).toContain('apart from the recurring phrases of mine');
    expect(prompt).not.toMatch(/Tamsin|Ravi|Gwilym|Oluwaseun|Ines|Bartek/);
    expect(masker.leaks()).toEqual([]);
  });
  it('never takes a draft under the cycle’s minimum to match a shorter habit', () => {
    const { prompt } = buildPrompt({
      kind: 'subject', subject: 'English', cycleName: 'Michaelmas 2026', limit: { unit: 'chars', min: 600, max: 850, hard: 900 }, usual: 200,
      voice: DEFAULT_SETTINGS.voice, fingerprint: [], exemplars: [], lessons: [], briefs: [], everyone: [], hideWords: '',
    });
    expect(prompt).toMatch(/Each report should be between 600 and \d+ characters/);
    expect(prompt).toContain('My own reports usually run shorter (about 200 characters)');
  });
});
