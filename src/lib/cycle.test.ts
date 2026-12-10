import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, rule, ruleSummary, sameRules, type Limit, type Pupil } from '../types';
import { measure, runChecks, type CheckCtx } from './checks';
import { buildPrompt, parseReply } from './prompt';

const pupil = (id: string, forename: string, surname: string, gender: Pupil['gender']): Pupil => ({
  id, isamsId: `S${id}`, forename, preferred: '', surname, gender, year: '9', form: '', house: '',
});
const barney = pupil('1', 'Barnaby', 'Ashcombe', 'm');
const ottilie = pupil('2', 'Ottilie', 'Farrow', 'f');

describe('cycle settings', () => {
  it('reads limits saved before templates had options as they behaved then', () => {
    expect(rule({ unit: 'chars', max: 900 })).toEqual({
      unit: 'chars', max: 900, min: 0, hardMin: false, hard: 900, spaces: true, on: true, target: 'warn', paragraphs: false, grades: '', guidance: '',
    });
    expect(sameRules({ subject: { unit: 'chars', max: 900 } }, { subject: rule({ unit: 'chars', max: 900 }) })).toBe(true);
  });
  it('keeps minimum, maximum and hard maximum in order', () => {
    expect(rule({ unit: 'chars', min: 1000, max: 800, hard: 500 })).toMatchObject({ min: 800, max: 800, hard: 800 });
    expect(rule({ unit: 'words', min: -5, max: 0 })).toMatchObject({ min: 0, max: 1, hard: 1 });
  });
  it('describes a rule in a line', () => {
    expect(ruleSummary(rule({ unit: 'chars', min: 600, max: 850, hard: 900 }))).toBe('810–900 characters (within 10% of the hard limit of 900)');
    expect(ruleSummary(rule({ unit: 'words', max: 150 }), true)).toBe('135–150 words');
    // An iSAMS minimum above 90% of the hard limit raises the floor.
    expect(ruleSummary(rule({ unit: 'chars', min: 580, max: 600, hard: 600 }), true)).toBe('580–600 chars');
    expect(ruleSummary(rule({ unit: 'chars', max: 150, on: false }))).toBe('not in this cycle');
  });
  it('supplies templates for all three report types with a range and a hard maximum', () => {
    for (const t of DEFAULT_SETTINGS.templates)
      for (const l of Object.values(t.limits)) expect(l.min! < l.max && l.max <= l.hard!).toBe(true);
  });
});

describe('length against the cycle', () => {
  const limit: Limit = { unit: 'chars', min: 10, max: 20, hard: 30 };
  it('places a count under 90% of the hard limit, within 10% of it, and over it', () => {
    expect(['abc', 'a'.repeat(25), 'a'.repeat(26), 'a'.repeat(27), 'a'.repeat(30), 'a'.repeat(31)].map((t) => measure(t, limit).state))
      .toEqual(['short', 'short', 'short', 'ok', 'ok', 'over']);
  });
  it('can leave spaces out of a character count', () => {
    expect(measure('ab cd ef', { ...limit, spaces: false }).n).toBe(6);
    expect(measure('ab cd ef', limit).n).toBe(8);
  });
});

describe('checks follow the cycle settings', () => {
  const base: CheckCtx = { pupil: barney, roster: [barney, ottilie], kind: 'subject', others: [], limit: { unit: 'words', min: 5, max: 12, hard: 15 } };
  const ids = (t: string, limit: Partial<Limit> = {}, extra: Partial<CheckCtx> = {}) =>
    runChecks(t, { ...base, ...extra, limit: { ...base.limit, ...limit } }).map((i) => `${i.id}:${i.level}`);
  it('red under 90% of the hard limit and over it, nothing within 10% of it', () => {
    expect(ids('Barney should plan.')).toContain('length:error');
    expect(ids('Barney writes well and reads a lot; he should plan his essays now.')).toContain('length:error');
    expect(ids('Barney writes well and reads a great deal at home; he should plan his essays far more carefully now.')).toContain('length:error');
    expect(ids('Barney writes well and reads a lot; he should plan his essays more carefully now.').filter((i) => /^(short|long|length)/.test(i))).toEqual([]);
  });
  it('asks for a target as strictly as the cycle says', () => {
    const t = 'Barney writes well and reads a great deal.';
    expect(ids(t)).toContain('target:warn');
    expect(ids(t, { target: 'required' })).toContain('target:error');
    expect(ids(t, { target: 'off' }).some((i) => i.startsWith('target'))).toBe(false);
  });
  it('flags a line break when one paragraph is asked for, and missing grades', () => {
    const t = 'Barney writes well.\n\nHe should plan each essay.';
    expect(ids(t)).toContain('paras:warn');
    expect(ids(t, { paragraphs: true })).not.toContain('paras:warn');
    expect(ids('Barney writes well. He should plan each essay.', { grades: 'Attainment, Effort' }, { grades: { Attainment: 'B' } })).toContain('grades:warn');
  });
});

describe('prompt follows the cycle settings', () => {
  const input = (limit: Limit) => ({
    kind: 'house' as const, subject: '', cycleName: 'Lent 2027', limit, voice: DEFAULT_SETTINGS.voice, fingerprint: [], exemplars: [], lessons: [],
    briefs: [{ pupil: barney, grades: {}, notes: [], previous: [], others: [] }], everyone: [barney, ottilie], hideWords: '',
  });
  it('gives the range and the hard maximum, the target rule, paragraphs and guidance', () => {
    const { prompt } = buildPrompt(input({ unit: 'chars', min: 1300, max: 1850, hard: 2000, spaces: false, target: 'off', paragraphs: true, guidance: 'Mention how Barnaby has settled.' }));
    expect(prompt).toContain('between 1840 and 1960 characters not counting spaces');
    expect(prompt).toContain('will not take more than 2000');
    expect(prompt).toContain('No target or next step is wanted');
    expect(prompt).toContain("houseparent's reports");
    expect(prompt).toContain('with a blank line between paragraphs');
    expect(prompt).toContain('Mention how {{P01}} has settled.');
    expect(prompt).not.toMatch(/Barnaby/);
  });
  it('keeps paragraph breaks in a reply only when they are allowed', () => {
    const { masker } = buildPrompt(input({ unit: 'chars', max: 900 }));
    const reply = '=== P01 ===\n{{P01}} has settled.\nHe is kind.\n\nHe should read more.';
    expect(parseReply(reply, masker, [barney])[0].text).toBe('Barnaby has settled. He is kind. He should read more.');
    expect(parseReply(reply, masker, [barney], true)[0].text).toBe('Barnaby has settled. He is kind.\n\nHe should read more.');
  });
});
