import { describe, expect, it } from 'vitest';
import type { Pupil } from '../types';
import { dropRepeats, pageLines, xmlLines, type Item, type Line } from './docs';
import { segment, tableSheet } from './segment';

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
      ['1', 'Geography', 'Matched by the name in the text'], ['3', 'Geography', 'Mentions more than one pupil'],
      ['2', 'Geography', 'Two pupils share this name'], ['', 'Geography', 'No pupil recognised'],
    ]);
  });
  it('uses a pupil named only in the file name', () => {
    const { segments } = segment(L('History', 'She has had an excellent term and her essay on the Reformation was among the best in the set this year.', 'Tutor', 'A fine term all round, with much to be proud of and a clear sense of what comes next for her.'), set, 'Kwame_Mensah-Lyle_Summer.pdf');
    expect(segments.map((s) => [s.pupilId, s.kind])).toEqual([['3', 'subject'], ['3', 'tutor']]);
  });
});
