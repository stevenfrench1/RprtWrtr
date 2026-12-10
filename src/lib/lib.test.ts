import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type Pupil } from '../types';
import { finalisable, lastTarget, runChecks, type CheckCtx, type Issue } from './checks';
import { autoMap, classify, guessDate, parseText, splitName, toRows, buildExport } from './isams';
import { makeMasker } from './pseudo';
import { buildPrompt, parseReply } from './prompt';
import { learnLesson, neutralise, personalise, pickExemplars, type Writing } from './voice';
import { decrypt, encrypt } from './backup';
import { applyImportedGender, assumeIfUnset, guessGender, pronounState } from './names';
import { detectOrder, rowsToPupils, wordsToRows, type Word } from './ocr';

const pupil = (id: string, forename: string, surname: string, gender: Pupil['gender'], preferred = ''): Pupil => ({
  id, isamsId: `S${id}`, forename, preferred, surname, gender, year: '9', form: '', house: '',
});
const barney = pupil('1', 'Barnaby', 'Ashcombe', 'm', 'Barney');
const ottilie = pupil('2', 'Ottilie', 'Farrow', 'f');
const kwame = pupil('3', 'Kwame', 'Mensah-Lyle', 'm');
const all = [barney, ottilie, kwame];

describe('pseudonymiser', () => {
  it('masks every form of a name and restores the preferred one', () => {
    const m = makeMasker([barney, ottilie], all, 'Larkrise');
    const out = m.mask('Barnaby Ashcombe helped Kwame; Barney and Farrow, Ottilie in Larkrise. Mr Jones agreed. a@b.co');
    expect(out).not.toMatch(/Barn|Ashcombe|Kwame|Farrow|Ottilie|Larkrise|Jones|a@b/);
    expect(out).toContain('{{P01}} {{P01.s}}');
    expect(out).toContain('{{Q01}}');
    expect(m.restore('{{P01}} and {{P02}} ({{P01.s}}), {P02} [[P01]]')).toBe('Barney and Ottilie (Ashcombe), Ottilie Barney');
  });
  it('reports lower-case names that slipped through', () => {
    const m = makeMasker([barney], all);
    m.mask('note about ashcombe and KWAME');
    expect(m.leaks().map((l) => l.toLowerCase()).sort()).toEqual(['ashcombe', 'kwame']);
  });
  it('lets the focus pupil win a shared forename', () => {
    const tomA = pupil('a', 'Tom', 'Abbot', 'm');
    const tomB = pupil('b', 'Tom', 'Baker', 'm');
    const m = makeMasker([tomA, tomB], [tomA, tomB]);
    expect(m.mask('Tom did well', tomB)).toBe('{{P02}} did well');
  });
});

describe('prompt', () => {
  const input = {
    kind: 'subject' as const, subject: 'History', cycleName: 'Michaelmas 2026',
    limit: { unit: 'chars' as const, max: 900 }, voice: DEFAULT_SETTINGS.voice, fingerprint: [],
    exemplars: [{ text: 'Kwame is persistent. Ottilie helped.', pupil: kwame }], lessons: [],
    briefs: [barney, ottilie].map((p) => ({
      pupil: p, grades: { Effort: '2' }, notes: [{ id: 'n', pupilId: p.id, date: '', text: `${p.forename} ${p.surname} sat with Kwame`, context: '' }],
      previous: [], others: [],
    })),
    everyone: all, hideWords: '',
  };
  it('contains no pupil names', () => {
    const { prompt, masker } = buildPrompt(input);
    expect(prompt).not.toMatch(/Barnaby|Barney|Ashcombe|Ottilie|Farrow|Kwame|Mensah/);
    expect(prompt).toContain('{{NAME}} is persistent');
    expect(prompt).toContain('<pupil id="P02" pronouns="she/her/her"');
    expect(masker.leaks()).toEqual([]);
  });
  it('shows a past report beside the notes it was written from, with names masked', () => {
    const { prompt } = buildPrompt({ ...input, exemplars: [{ text: 'Kwame has grown in confidence this year.', pupil: kwame, notes: ['Kwame: grown in confidence, sat with Ottilie'] }, { text: 'Ottilie reads widely.', pupil: ottilie }] });
    expect(prompt).toContain('<my_notes>\n- {{NAME}}: grown in confidence, sat with {{P02}}\n</my_notes>');
    expect(prompt).toContain('<my_report>\n{{NAME}} has grown in confidence this year.\n</my_report>');
    expect(prompt).toContain('<example n="2">\n{{NAME}} reads widely.\n</example>');
    expect(prompt).toContain('how I turned shorthand into sentences');
    expect(prompt).not.toMatch(/Kwame|Ottilie/);
  });
  it('parses a reply and restores names', () => {
    const { masker } = buildPrompt(input);
    const reply = 'Here you go\n=== P01 ===\n{{P01}} has had a good term.\nHe should plan.\nQUERY: any test marks?\n\n**P02**\n{{P02}} reads widely — and it shows.';
    const out = parseReply(reply, masker, [barney, ottilie]);
    expect(out).toEqual([
      { pupilId: '1', text: 'Barney has had a good term. He should plan.', query: 'any test marks?' },
      { pupilId: '2', text: 'Ottilie reads widely, and it shows.', query: '' },
    ]);
  });
});

describe('checks', () => {
  const ctx: CheckCtx = { pupil: barney, roster: all, limit: { unit: 'chars', max: 60 }, kind: 'subject', others: [] };
  const ids = (t: string, c = ctx) => runChecks(t, c).map((i) => i.id);
  it('catches the mistakes that embarrass', () => {
    const got = ids('Ottilie has delved into her work and {{P01}} is a testament to effort, and it goes on rather too long.');
    for (const id of ['name', 'noname', 'pronoun', 'placeholder', 'length', 'tells', 'target']) expect(got).toContain(id);
  });
  it('passes a clean report', () => {
    expect(ids('Barney plans well now. He should read far more.', { ...ctx, limit: { unit: 'words', max: 10 } })).toEqual([]);
  });
  it('spots phrases shared across the set', () => {
    const others = [{ name: 'Ottilie', text: 'Ottilie has worked with real purpose throughout this long term.' }];
    expect(ids('Barney has worked with real purpose throughout this long term. He should rest.', { ...ctx, limit: { unit: 'chars', max: 500 }, others })).toContain('repeat');
  });
  it('does not block a report that mentions a classmate of the other sex', () => {
    const c = { ...ctx, pupil: ottilie, limit: { unit: 'chars' as const, max: 500 } };
    expect(ids('Ottilie lent him her notes. She should speak up.', c).filter((i) => i.startsWith('pronoun'))).toEqual(['pronoun-mix']);
    expect(ids('Ottilie did his best. More of that, and a target next term.', c)).toContain('pronoun');
  });
  it('finds the last target', () => {
    expect(lastTarget('He is fine. He should plan on paper. Good luck.')).toBe('He should plan on paper.');
  });
});

describe('iSAMS files', () => {
  const sheet = parseText('Report export\nSchool ID,Pupil Name,Gender,Set Code,Effort Grade,Comment,Odd\n101,"Ashcombe, Barnaby",M,9H2,2,"Good, mostly.",x\n102,Ottilie Farrow,F,9H2,1,,y\n');
  it('finds the header row and maps columns', () => {
    expect(sheet.headers[0]).toBe('School ID');
    expect(autoMap(sheet.headers)).toEqual({
      'School ID': 'isamsId', 'Pupil Name': 'fullName', Gender: 'gender', 'Set Code': 'set', 'Effort Grade': 'grade', Comment: 'comment', Odd: 'ignore',
    });
  });
  it('turns rows into records', () => {
    const rows = toRows(sheet, autoMap(sheet.headers));
    expect(rows[0]).toMatchObject({ isamsId: '101', forename: 'Barnaby', surname: 'Ashcombe', gender: 'm', set: '9H2', comment: 'Good, mostly.', grades: { 'Effort Grade': '2' } });
    expect(rows[1]).toMatchObject({ forename: 'Ottilie', surname: 'Farrow', gender: 'f' });
  });
  it('splits names and guesses dates', () => {
    expect(splitName('de la Mare, Walter John')).toEqual({ surname: 'de la Mare', forename: 'Walter' });
    expect(guessDate('Lent 2025-26', 'x')).toBe('2026-03-25');
    expect(guessDate('Michaelmas 2025', 'x')).toBe('2025-12-10');
    expect(guessDate('Interim', 'x')).toBe('x');
  });
  it('builds an export keyed on School ID', () => {
    const r = { id: 'r', cycleId: 'c', pupilId: '1', groupId: 'g', kind: 'subject' as const, subject: 'History', author: '', mine: true, grades: { Effort: '2' }, text: ' Fine. ', aiDraft: '', query: '', status: 'final' as const, copied: false, updatedAt: 0 };
    const out = buildExport([r, { ...r, id: 'd', pupilId: '2', status: 'draft' }], new Map(all.map((p) => [p.id, p])), new Map(), { ...DEFAULT_SETTINGS.exportCfg, includeNames: false });
    expect(out).toEqual({ headers: ['School ID', 'Effort', 'Comment'], rows: [['S1', '2', 'Fine.']] });
  });
});

describe('recognising dropped files', () => {
  const kind = (csv: string) => { const sh = parseText(csv); return classify(sh, autoMap(sh.headers)).kind; };
  it('tells class lists, reports, grades and templates apart', () => {
    expect(kind('School ID,Forename,Surname,Set Code\n1,A,B,9H2\n')).toBe('roster');
    expect(kind('School ID,Forename,Surname,Report Cycle,Comment\n1,A,B,Lent 2026,Good term.\n')).toBe('reports');
    expect(kind('School ID,Pupil Name,Effort Grade,Comment\n1,"B, A",2,\n')).toBe('grades');
    expect(kind('School ID,Pupil Name,Effort Grade\n1,"B, A",2\n')).toBe('grades');
    expect(kind('School ID,Pupil Name,Subject,Comment\n')).toBe('template');
    expect(kind('School ID,Pupil Name,Comment\n1,"B, A",\n2,"D, C",\n')).toBe('template');
    expect(kind('Colour,Shape\nred,round\n')).toBe('unknown');
  });
  it('exports to a template column for column', () => {
    const sh = parseText('txtSchoolID,Pupil Name,Report Cycle,Effort,Internal Ref,Teacher Comment\n');
    const mapping = { ...autoMap(sh.headers), 'Teacher Comment': 'comment', Effort: 'grade' };
    const r = { id: 'r', cycleId: 'c', pupilId: '1', groupId: 'g', kind: 'subject' as const, subject: 'History', author: '', mine: true, grades: { Effort: '2' }, text: 'Fine.', aiDraft: '', query: '', status: 'final' as const, copied: false, updatedAt: 0 };
    const out = buildExport([r], new Map(all.map((p) => [p.id, p])), new Map(), { ...DEFAULT_SETTINGS.exportCfg, template: { name: 't.csv', headers: sh.headers, mapping } }, 'Michaelmas 2026');
    expect(out).toEqual({ headers: sh.headers, rows: [['S1', 'Ashcombe, Barnaby', 'Michaelmas 2026', '2', '', 'Fine.']] });
  });
});

describe('voice', () => {
  it('learns from an edit', () => {
    expect(learnLesson('A is good. B is a testament to work. C.', 'A is good. B works hard. C.')).toEqual({ before: 'B is a testament to work.', after: 'B works hard.' });
    expect(learnLesson('Same.', 'Same.')).toBeNull();
  });
  it('picks examples with their notes first, and ones free of machine-like wording before the rest', () => {
    const w = (id: string, text: string, day: number, notes?: string[]): Writing => ({
      id, raw: text + 'x'.repeat(130), text: text + 'x'.repeat(130), kind: 'subject', subject: 'English', date: `2024-06-${String(day).padStart(2, '0')}`, group: 'g', ...(notes ? { notes } : {}),
    });
    const items = [w('a', 'Her work is a testament to effort. ', 9), w('b', 'Plain and true. ', 8), w('c', 'Notes behind this one. ', 1, ['reads widely']), w('d', 'Another plain one. ', 7), w('e', 'Older plain one. ', 2)];
    expect(pickExemplars(items, 'subject', 'English', 0, 4).map((x) => x.id)).toEqual(['c', 'b', 'd', 'e']);
    expect(pickExemplars(items.filter((x) => x.id !== 'c'), 'subject', 'English', 0, 2).map((x) => x.id)).toEqual(['b', 'd']);
  });
  it('de-names and re-names phrases', () => {
    expect(personalise(neutralise('Barney talks well. Barnaby too.', barney), ottilie)).toBe('Ottilie talks well. Ottilie too.');
  });
});

describe('backup', () => {
  it('round-trips and rejects a wrong passphrase', async () => {
    const file = await encrypt('{"pupils":[1]}', 'correct horse');
    expect(file).not.toContain('pupils');
    expect(await decrypt(file, 'correct horse')).toBe('{"pupils":[1]}');
    await expect(decrypt(file, 'wrong')).rejects.toThrow(/Wrong passphrase/);
  });
});

describe('pronouns from names', () => {
  it('assumes only when the name is clear-cut', () => {
    expect(guessGender('Henrietta')).toEqual({ gender: 'f', basis: 'assumed' });
    expect(guessGender('Jean-Paul').basis).toBe('unknown');
    expect(guessGender('Alex').basis).toBe('ambiguous');
    expect(guessGender('Samuel', 'Sam')).toEqual({ gender: 'm', basis: 'assumed' });
    expect(guessGender('Kasimir').basis).toBe('unknown');
  });
  it('keeps a pronoun the teacher confirmed, whatever later imports say', () => {
    const p = pupil('9', 'Alex', 'Pym', 'x');
    expect(assumeIfUnset(p)).toBe(false); // either-way name: never guessed
    applyImportedGender(p, 'm'); // a file says male
    expect([p.gender, p.genderSrc]).toEqual(['m', 'file']);
    applyImportedGender(p, 'f', true); // the teacher corrects it by hand
    applyImportedGender(p, 'm'); // the same file is imported again
    expect(assumeIfUnset(p)).toBe(false);
    expect([p.gender, p.genderSrc]).toEqual(['f', 'confirmed']);
    const q = pupil('8', 'George', 'Hartley', 'x');
    assumeIfUnset(q);
    applyImportedGender(q, 'f'); // a file overrides a mere assumption
    expect([q.gender, q.genderSrc]).toEqual(['f', 'file']);
  });
  it('tracks where pronouns came from', () => {
    expect(pronounState({ gender: 'x' })).toBe('unset');
    expect(pronounState({ gender: 'm', genderSrc: 'assumed' })).toBe('assumed');
    expect(pronounState({ gender: 'x', genderSrc: 'confirmed' })).toBe('confirmed');
    expect(pronounState({ gender: 'f' })).toBe('confirmed');
  });
});

describe('class list screenshots', () => {
  // Lay words out as a recogniser would report them: one entry per word with its box.
  const layout = (table: string[][], colX: number[]): Word[] =>
    table.flatMap((row, r) =>
      row.flatMap((cell, c) => {
        let x = colX[c];
        return cell.split(' ').filter(Boolean).map((text) => {
          const w = { text, x0: x, x1: x + text.length * 8, y0: r * 30 + (c % 2), y1: r * 30 + 14, conf: 92 };
          x = w.x1 + 5;
          return w;
        });
      }),
    );
  it('reads a grid with tick-boxes, IDs and separate name columns', () => {
    const rows = wordsToRows(layout([
      ['', 'School ID', 'Surname', 'Forename', 'Form', 'House'],
      ['O', '101234', 'Ashcombe', 'Barnaby', '9B', 'Larkrise'],
      ['J', '101377', 'Farrow', 'Ottilie', '9B', 'Larkrise'],
      ['', '100982', 'Mensah-Lyle', 'Kwame', '9B', 'Larkrise'],
      ['Oo', '101200', 'de Souza', 'Charlie', '9B', 'Larkrise'],
    ], [10, 60, 180, 340, 480, 560]));
    expect(rowsToPupils(rows, 'forenameFirst').map((p) => `${p.forename}|${p.surname}|${p.isamsId}`)).toEqual([
      'Barnaby|Ashcombe|101234', 'Ottilie|Farrow|101377', 'Kwame|Mensah-Lyle|100982', 'Charlie|de Souza|101200',
    ]);
  });
  it('reads names without a header, using known forenames to tell the columns apart', () => {
    const rows = wordsToRows(layout([['Ashcombe', 'Barnaby', 'M'], ['Farrow', 'Ottilie', 'F'], ['Zielinski', 'Kasimir', 'M']], [10, 200, 380]));
    expect(rowsToPupils(rows, 'forenameFirst').map((p) => `${p.forename} ${p.surname} ${p.gender}`)).toEqual(['Barnaby Ashcombe m', 'Ottilie Farrow f', 'Kasimir Zielinski m']);
  });
  it('reads one-column lists in either order', () => {
    const a = wordsToRows(layout([['1', 'ASHCOMBE, Barnaby'], ['2', "O'CONNOR, Niamh"]], [10, 60]));
    expect(rowsToPupils(a, detectOrder(a)).map((p) => `${p.forename} ${p.surname}`)).toEqual(['Barnaby Ashcombe', "Niamh O'Connor"]);
    const b = wordsToRows(layout([['Farrow Ottilie'], ['Voss Henrietta'], ['DE SOUZA Charlie']], [10]));
    expect(detectOrder(b)).toBe('surnameFirst');
    expect(rowsToPupils(b, 'surnameFirst').map((p) => `${p.forename} ${p.surname}`)).toEqual(['Ottilie Farrow', 'Henrietta Voss', 'Charlie De Souza']);
  });
});

describe('marking drafts final together', () => {
  const row = (id: string, status: 'todo' | 'draft' | 'final', text: string) => ({ r: { id, status, text } });
  const issues = new Map<string, Issue[]>([
    ['red', [{ id: 'length', level: 'error', msg: 'Under the minimum' }]],
    ['amber', [{ id: 'target', level: 'warn', msg: 'No clear target' }]],
  ]);

  it('takes drafts with text and no red checks, holds back those with red checks, and leaves the rest alone', () => {
    const rows = [row('ok', 'draft', 'Done.'), row('amber', 'draft', 'Nearly.'), row('red', 'draft', 'Too short.'), row('blank', 'draft', '  '), row('fin', 'final', 'Already.'), row('todo', 'todo', '')];
    const { ready, held } = finalisable(rows, issues);
    expect(ready.map((x) => x.r.id)).toEqual(['ok', 'amber']);
    expect(held.map((x) => x.r.id)).toEqual(['red']);
  });
});
