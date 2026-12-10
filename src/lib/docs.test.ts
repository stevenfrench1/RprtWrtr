import { describe, expect, it } from 'vitest';
import type { Pupil } from '../types';
import { dropRepeats, pageLines, tidyLines, xmlLines, type Item, type Line } from './docs';
import { guessDate } from './isams';
import { cycleFromName, looksLikeNotes, segment, tableSheet, usedName } from './segment';

const pupil = (id: string, forename: string, surname: string, preferred = ''): Pupil => ({
  id, isamsId: `S${id}`, forename, preferred, surname, gender: 'x', year: '9', form: '', house: '',
});
const set = [pupil('1', 'Barnaby', 'Ashcombe', 'Barney'), pupil('2', 'Ottilie', 'Farrow'), pupil('3', 'Kwame', 'Mensah-Lyle'), pupil('4', 'Ottilie', 'Voss')];
const L = (...t: string[]): Line[] => t.map((text) => ({ text }));
const long = (who: string) => `${who} has had a thoughtful and productive term, contributing well in lessons and writing with growing precision about the causes of the Civil War.`;

describe('reading Word documents', () => {
  const p = (t: string, style = '') => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
  it('reads paragraphs, headings, split runs and entities', () => {
    const xml = `<w:document><w:body>${p('History', 'Heading1')}<w:p><w:r><w:t>Tom &amp; </w:t></w:r><w:r><w:tab/><w:t>Jerry</w:t></w:r></w:p><w:p/><w:sectPr/></w:body></w:document>`;
    expect(xmlLines(xml)).toEqual([{ text: 'History', heading: true }, { text: 'Tom & Jerry' }]);
  });
  it('reads table rows as cells', () => {
    const xml = `<w:tbl><w:tblPr/><w:tr><w:trPr/><w:tc><w:tcPr/>${p('Name')}</w:tc><w:tc>${p('Comment')}</w:tc></w:tr><w:tr><w:tc>${p('Ottilie Farrow')}</w:tc><w:tc>${p('One.')}${p('Two.')}</w:tc></w:tr></w:tbl>`;
    expect(xmlLines(xml).map((l) => l.cells)).toEqual([['Name', 'Comment'], ['Ottilie Farrow', 'One. Two.']]);
  });
  it('treats a table with headings as a spreadsheet', () => {
    const lines: Line[] = [{ text: 'Reports' }, ...[['Pupil Name', 'Effort', 'Comment'], ['Farrow, Ottilie', '1', long('Ottilie')], ['Kwame Mensah-Lyle', '2', long('Kwame')]].map((cells) => ({ text: cells.join(' '), cells }))];
    const s = tableSheet(lines, 'a.docx')!;
    expect(s.headers).toEqual(['Pupil Name', 'Effort', 'Comment']);
    expect(s.rows).toHaveLength(2);
    expect(tableSheet(L('Ottilie Farrow', long('Ottilie')), 'b.docx')).toBeNull();
  });
});

describe('reading PDFs', () => {
  const line = (str: string, y: number, x = 72, h = 11): Item => ({ str, x, y, w: str.length * 5.2, h });
  it('joins wrapped lines into paragraphs and keeps headings apart', () => {
    const full = 'x'.repeat(88);
    const out = pageLines([
      line('Barnaby Ashcombe', 760, 72, 16), line(full, 730), line(full, 717), line('ends here.', 704),
      line('Effort:', 680), line('2', 680, 110), line('Attainment:', 680, 300), line('B', 680, 362),
      line(full, 650), line('and the last line.', 637),
    ]);
    expect(out.map((l) => l.text.length > 60 ? `para${l.text.length}` : l.text)).toEqual(['Barnaby Ashcombe', 'para188', 'Effort: 2', 'Attainment: B', 'para107']);
    expect(out[0].heading).toBe(true);
  });
  it('drops page numbers and running headers', () => {
    const page = (n: number) => L('Larkrise School Reports', `Body text for page ${n}`, 'History', `Page ${n} of 3`);
    expect(dropRepeats([page(1), page(2), page(3)]).map((l) => l.text)).toEqual(['Body text for page 1', 'History', 'Body text for page 2', 'History', 'Body text for page 3', 'History']);
  });
});

describe('splitting a document into reports', () => {
  it('uses name headings, in several styles', () => {
    const { segments, cycle } = segment(L('Year 9 History', 'Summer Term 2026', 'Barney Ashcombe', long('Barney'), 'A second paragraph about Barney.', 'FARROW, Ottilie (9B)', long('Ottilie'), 'Name: Kwame Mensah-Lyle', 'Effort: 2', long('Kwame')), set);
    expect(cycle).toBe('Summer 2026');
    expect(segments.map((s) => [s.pupilId, s.subject, s.unsure])).toEqual([['1', 'History', ''], ['2', 'History', ''], ['3', 'History', '']]);
    expect(segments[0].text).toContain('A second paragraph');
    expect(segments[2].grades).toEqual({ Effort: '2' });
    expect(segments[2].text.startsWith('Kwame has')).toBe(true);
  });
  it('reads a name and its report on one line', () => {
    const { segments } = segment(L(`Ottilie Farrow: ${long('Ottilie')}`, `Kwame Mensah-Lyle - ${long('Kwame')}`), set);
    expect(segments.map((s) => [s.pupilId, s.text.slice(0, 12)])).toEqual([['2', 'Ottilie has '], ['3', 'Kwame has ha']]);
  });
  it('reads a full report for one pupil with subject, tutor and house sections', () => {
    const { segments } = segment(L('Pupil: Ottilie Voss', 'Form: 9B', 'History - Mr S French', 'Effort: 1', long('Ottilie'), 'Mathematics', 'Teacher: Mrs A Okafor', long('Ottilie'), 'Tutor Report', long('Ottilie'), "Housemaster's Comment", long('Ottilie'), "Headmaster's Comment", 'Well done.'), set);
    expect(segments.map((s) => [s.pupilId, s.kind, s.subject, s.author, s.skip])).toEqual([
      ['4', 'subject', 'History', 'Mr S French', false], ['4', 'subject', 'Mathematics', 'Mrs A Okafor', false],
      ['4', 'tutor', '', '', false], ['4', 'house', '', '', false], ['4', 'house', '', '', true],
    ]);
    expect(segments[0].grades).toEqual({ Effort: '1' });
  });
  it('reads label and value tables, one per pupil', () => {
    const row = (...cells: string[]): Line => ({ text: cells.join(' '), cells });
    const { segments } = segment([row('Name', 'Barnaby Ashcombe'), row('Subject', 'Latin'), row('Attainment', 'B+'), row('Comment', long('Barney')), row('Name', 'Kwame Mensah-Lyle'), row('Subject', 'Latin'), row('Comment', long('Kwame'))], set);
    expect(segments.map((s) => [s.pupilId, s.subject, s.grades.Attainment ?? ''])).toEqual([['1', 'Latin', 'B+'], ['3', 'Latin', '']]);
  });
  it('offers unknown names as new pupils, and does not mistake ordinary lines for names', () => {
    const { segments } = segment(L('Report Card', 'Henrietta Blythe-Carew', long('Henrietta'), 'Student: Zzyx Qwerty', long('Zzyx')), set);
    expect(segments.map((s) => [s.name, s.pupilId, s.unsure])).toEqual([['Henrietta Blythe-Carew', '', 'Not a pupil on file'], ['Zzyx Qwerty', '', 'Not a pupil on file']]);
  });
  it('falls back to the name each paragraph mentions, and flags doubt', () => {
    const { segments } = segment(L('Geography', long('Barney'), long('Kwame') + ' He works well with Barney.', long('Ottilie'), long('Someone'), 'Will this do?'), set);
    expect(segments.map((s) => [s.pupilId, s.subject, s.unsure])).toEqual([
      ['1', 'Geography', 'Matched by first name'], ['3', 'Geography', 'Mentions more than one pupil'],
      ['', 'Geography', 'Two pupils share this name'], ['', 'Geography', 'No pupil recognised'],
    ]);
  });
  it('uses a pupil named only in the file name', () => {
    const { segments } = segment(L('History', 'She has had an excellent term and her essay on the Reformation was among the best in the set this year.', 'Tutor', 'A fine term all round, with much to be proud of and a clear sense of what comes next for her.'), set, 'Kwame_Mensah-Lyle_Summer.pdf');
    expect(segments.map((s) => [s.pupilId, s.kind])).toEqual([['3', 'subject'], ['3', 'tutor']]);
  });
});

// Shapes taken from real report files: names here are made up.
const para = (who: string, rest = 'has had a thoughtful year, contributing well in lessons and writing with growing precision about the poems we read together this term.') => `${who} ${rest}`;

describe('reports pasted in from a chat assistant', () => {
  it('turns markdown headings into headings, mends a split one and drops bold marks', () => {
    const out = tidyLines(L('**Pargeter Ottoline**', para('Ottoline'), '**Cr', 'abbe Wenceslas**', para('Wenceslas'), '### Ysolde', 'She is **very** able.'));
    expect(out).toEqual([
      { text: 'Pargeter Ottoline', heading: true }, { text: para('Ottoline') }, { text: 'Crabbe Wenceslas', heading: true },
      { text: para('Wenceslas') }, { text: 'Ysolde', heading: true }, { text: 'She is very able.' },
    ]);
  });
  it('reads a paragraph set all in bold as a heading', () => {
    const run = (t: string, b: boolean) => `<w:r>${b ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${t}</w:t></w:r>`;
    const xml = `<w:p><w:pPr><w:rPr><w:b/></w:rPr></w:pPr>${run('Ottoline ', true)}${run('Pargeter', true)}</w:p><w:p>${run('Ottoline has ', false)}${run('worked', true)}</w:p><w:p><w:r><w:rPr><w:b w:val="0"/></w:rPr><w:t>Plain</w:t></w:r></w:p>`;
    expect(xmlLines(xml)).toEqual([{ text: 'Ottoline Pargeter', heading: true }, { text: 'Ottoline has worked' }, { text: 'Plain' }]);
  });
});

describe('name headings found by the shape of the page', () => {
  it('reads "Surname Forename" headings, unusual names and nicknames', () => {
    const { segments } = segment(L('Pargeter Ottoline', para('Ottoline'), 'Crabbe Wenceslas', para('Wenceslas'), 'Ng Thea', para('Thea'), 'Ashby Crane Ysolde', para('Ysolde'), 'Strand Araminta', `After a slow start, Minty has ${'settled well and written with care. '.repeat(3)}Minty should now read more widely.`), []);
    expect(segments.map((s) => [s.forename, s.surname, s.preferred])).toEqual([
      ['Ottoline', 'Pargeter', ''], ['Wenceslas', 'Crabbe', ''], ['Thea', 'Ng', ''], ['Ysolde', 'Ashby Crane', ''], ['Araminta', 'Strand', 'Minty'],
    ]);
    expect(segments.every((s) => s.unsure === 'Not a pupil on file')).toBe(true);
  });
  it('reads "Forename Surname" headings even when the forename is not on the list', () => {
    const { segments } = segment(L('Tobiah Quarrell', para('Tobiah'), 'Ezzie Morland', para('Ezzie'), 'Bartholomew Penhaligon', para('Bart')), []);
    expect(segments.map((s) => [s.forename, s.surname, s.preferred])).toEqual([['Tobiah', 'Quarrell', ''], ['Ezzie', 'Morland', ''], ['Bartholomew', 'Penhaligon', 'Bart']]);
  });
  it('matches first-name headings to the set they belong to', () => {
    const pupils = [...set, pupil('5', 'Ottoline', 'Pargeter'), pupil('6', 'Wenceslas', 'Crabbe'), pupil('7', 'Ottoline', 'Elsewhere')];
    const groups = [{ id: 'g', name: '9En1', kind: 'subject' as const, subject: 'English', pupilIds: ['2', '5', '6'] }];
    const lines = L('Ottoline', para('Ottoline'), 'Wenceslas', para('Wenceslas'), 'Kwame', para('Kwame'), 'Hephzibah', para('Hephzibah'));
    expect(segment(lines, pupils).segments.map((s) => [s.pupilId, s.unsure])).toEqual([
      ['', 'Two pupils share this name'], ['6', 'Matched by first name'], ['3', 'Matched by first name'], ['', 'First name only'],
    ]);
    expect(segment(lines, pupils, '', groups).segments[0].pupilId).toBe('5');
  });
  it('fills in the surname of a pupil first added under a first name alone', () => {
    const pupils = [pupil('8', 'Hephzibah', ''), pupil('9', 'Ottoline', '')];
    const { segments } = segment(L('Hephzibah Tull', para('Hephzibah'), 'Ottoline Pargeter', para('Ottoline'), 'Wenceslas Crabbe', para('Wenceslas')), pupils);
    expect(segments.map((s) => [s.pupilId, s.surname, s.unsure])).toEqual([['8', 'Tull', 'Matched by first name'], ['9', 'Pargeter', 'Matched by first name'], ['', 'Crabbe', 'Not a pupil on file']]);
  });
  it('does not match a first name alone when most of the document is new', () => {
    const pupils = [pupil('8', 'Hephzibah', ''), pupil('9', 'Ottoline', 'Elsewhere')];
    const { segments } = segment(L('Hephzibah Tull', para('Hephzibah'), 'Ysolde Marchbank', para('Ysolde'), 'Wenceslas Crabbe', para('Wenceslas'), 'Ottoline', para('Ottoline')), pupils);
    expect(segments.map((s) => [s.pupilId, s.surname, s.unsure])).toEqual([
      ['', 'Tull', 'Not a pupil on file'], ['', 'Marchbank', 'Not a pupil on file'], ['', 'Crabbe', 'Not a pupil on file'], ['', '', 'First name only; another Ottoline is on file'],
    ]);
  });
  it('keeps nicknames but not slips of the keyboard', () => {
    expect([usedName('Frederick', 'Watt', 'Freddie has been a pleasure.'), usedName('Katherine', 'Orr', 'Katharine has been a pleasure. Katharine is able.'), usedName('Alexandra', 'Hume', 'After a hard term, Sandy has worked well. Sandy should read more.')]).toEqual(['Freddie', '', 'Sandy']);
  });
  it('does not take ordinary short lines for names', () => {
    const { segments } = segment(L('Summary', para('Barney'), 'Next Steps', para('Kwame')), set);
    expect(segments.map((s) => s.pupilId)).toEqual(['1', '3']);
  });
});

describe('tables of names with no heading row', () => {
  const row = (...cells: string[]): Line => ({ text: cells.join(' '), cells });
  it('reads "Surname | Forename | Notes", working out which column is which', () => {
    const { segments } = segment([row('Pargeter', 'Ottoline', 'Says little but misses nothing; Ottoline should argue her case in essays.'), row('Oduya', 'Wenceslas', 'Lively in debate, first to volunteer. Spelling still careless under time.'), row('Crabbe', 'Ysolde', 'Ysolde is bolder in class now; next, longer quotations and closer reading.')], []);
    expect(segments.map((s) => [s.forename, s.surname])).toEqual([['Ottoline', 'Pargeter'], ['Wenceslas', 'Oduya'], ['Ysolde', 'Crabbe']]);
  });
  it('reads "Forename | Notes"', () => {
    const { segments } = segment([row('Ottoline', 'Is good company in class. Some flair, but the homework comes in late.'), row('Wenceslas', 'Never misses a deadline; careful note-taker. Mock was a step up.')], []);
    expect(segments.map((s) => [s.forename, s.surname, s.unsure, s.text.slice(0, 5)])).toEqual([['Ottoline', '', 'First name only', 'Is go'], ['Wenceslas', '', 'First name only', 'Never']]);
  });
});

describe('paragraphs that open with the name', () => {
  it('takes each name from the opening words, and keeps a "she" paragraph with the one before', () => {
    const { segments } = segment(L(para('Ottoline'), para('Wenceslas,', 'for all his reserve in class, writes with real verve and has a sharp ear for the rhythm of a sentence.'), "Hephzibah's essays on the war poets were the most thoughtful in the group and her spelling has tightened up.", 'She should next try planning timed answers on paper before she writes, and keep a list of quotations.'), []);
    expect(segments.map((s) => [s.forename, s.unsure])).toEqual([['Ottoline', 'First name only'], ['Wenceslas', 'First name only'], ['Hephzibah', 'First name only']]);
    expect(segments[2].text).toContain('She should next');
  });
});

describe('cycle, subject and notes from the file', () => {
  it('reads the cycle from the file name', () => {
    expect(['Short_5_Dec-2324.docx', 'Long_1_June2324.docx', 'Summer_2026_reports.pdf', 'Y9 Lent 2025-26.docx', 'Reports Michaelmas2526.docx', 'Mayhew notes.docx'].map(cycleFromName))
      .toEqual(['December 2023', 'June 2024', 'Summer 2026', 'Lent 2026', 'Michaelmas 2025', '']);
    expect([guessDate('December 2023', 'x'), guessDate('June 2024', 'x')]).toEqual(['2023-12-15', '2024-06-15']);
  });
  it('prefers the cycle the document itself names', () => {
    expect(segment(L('Trinity Term 2026', 'Ottilie Farrow', long('Ottilie')), set, 'Long_June2324.docx').cycle).toBe('Trinity 2026');
  });
  it('guesses the subject only when the reports agree on it', () => {
    const inEnglish = (w: string) => para(w, 'has worked hard in English this year and should be proud of the progress she has made with her essays.');
    expect(segment(L('Ottoline', inEnglish('Ottoline'), 'Wenceslas', inEnglish('Wenceslas'), 'Ysolde', para('Ysolde')), []).subject).toBe('English');
    expect(segment(L('History', 'Ottoline', inEnglish('Ottoline'), 'Wenceslas', inEnglish('Wenceslas')), []).subject).toBe('');
  });
  it('knows a notes file by its name', () => {
    expect(['Long_3_June2324_Notes.docx', 'notes 9C.pdf', 'Long_3_June2324.docx', 'Nottingham.docx'].map(looksLikeNotes)).toEqual([true, true, false, false]);
  });
});
