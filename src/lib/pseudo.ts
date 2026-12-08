import { knownAs, type Pupil } from '../types';

/**
 * Pseudonymisation. Before any text is shown for copying to an AI assistant,
 * every known pupil name is swapped for a placeholder such as {{P01}}; the
 * mapping never leaves the device and is used to restore names in the reply.
 */
export interface Masker {
  /** Mask a piece of text. Names of `focus` win when two pupils share a name. */
  mask(text: string, focus?: Pupil): string;
  /** Mask, then label the focus pupil with a fixed placeholder such as {{NAME}}. */
  maskAs(text: string, focus: Pupil, label: string): string;
  restore(text: string): string;
  token(pupilId: string): string;
  /** Name-like words that survived masking in the text masked so far. */
  leaks(): string[];
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const B = '(?<![\\p{L}\\p{N}])';
const A = '(?![\\p{L}\\p{N}])';

// Names that are also everyday words; a lower-case hit on these is not a leak.
const COMMON = new Set(
  'will may mark rose grace hope faith joy art bill rob pat summer april june august penny daisy holly ivy iris lily violet hunter mason chase grant miles rich frank bob sky brown white green black young long king day wood hill bell cook price read sharp small little best good wise short strong bishop page ford lane field marsh park church cross hall knight law love moon noble rice west north south east'.split(
    ' ',
  ),
);

export function pronouns(g: Pupil['gender']) {
  return g === 'm' ? 'he/him/his' : g === 'f' ? 'she/her/her' : 'they/them/their';
}

export function makeMasker(batch: Pupil[], everyone: Pupil[], hideWords = ''): Masker {
  const tokens = new Map<string, string>();
  const byToken = new Map<string, Pupil>();
  batch.forEach((p, i) => tokens.set(p.id, `P${String(i + 1).padStart(2, '0')}`));
  let q = 0;
  for (const p of everyone) if (!tokens.has(p.id)) tokens.set(p.id, `Q${String(++q).padStart(2, '0')}`);
  const all = [...batch, ...everyone.filter((p) => !batch.includes(p))];
  for (const p of all) byToken.set(tokens.get(p.id)!, p);

  const hidden = hideWords
    .split(/[\n,]/)
    .map((w) => w.trim())
    .filter((w) => w.length > 1);
  const hiddenRe = hidden.length ? new RegExp(`${B}(${hidden.map(esc).join('|')})${A}`, 'giu') : null;
  const found = new Set<string>();

  const table = (order: Pupil[]) => {
    const map = new Map<string, string>();
    const put = (k: string, v: string) => {
      const key = k.trim();
      if (key.length > 1 && !map.has(key)) map.set(key, v);
    };
    for (const p of order) {
      const t = tokens.get(p.id)!;
      for (const first of new Set([p.forename, p.preferred])) {
        if (first && p.surname) {
          put(`${first} ${p.surname}`, `{{${t}}} {{${t}.s}}`);
          put(`${p.surname}, ${first}`, `{{${t}.s}}, {{${t}}}`);
        }
      }
    }
    for (const p of order) {
      const t = tokens.get(p.id)!;
      put(p.forename, `{{${t}}}`);
      put(p.preferred, `{{${t}}}`);
      put(p.surname, `{{${t}.s}}`);
    }
    return map;
  };
  const baseTable = table(all);
  const compile = (m: Map<string, string>) => {
    const keys = [...m.keys()].sort((a, b) => b.length - a.length);
    return keys.length ? new RegExp(`${B}(${keys.map(esc).join('|')})${A}`, 'gu') : null;
  };
  const baseRe = compile(baseTable);

  // Case-insensitive sweep for anything name-like that slipped through.
  const nameWords = new Set<string>();
  for (const p of all)
    for (const n of [p.forename, p.preferred, p.surname]) {
      const w = n.trim().toLowerCase();
      if (w.length > 2 && !COMMON.has(w)) nameWords.add(w);
    }
  const sweepRe = nameWords.size
    ? new RegExp(`${B}(${[...nameWords].map(esc).join('|')})${A}`, 'giu')
    : null;

  function mask(text: string, focus?: Pupil) {
    if (!text) return '';
    let m = baseTable;
    let re = baseRe;
    if (focus) {
      m = table([focus, ...all.filter((p) => p !== focus)]);
      re = compile(m);
    }
    let out = re ? text.replace(re, (hit) => m.get(hit) ?? hit) : text;
    if (hiddenRe) out = out.replace(hiddenRe, '[redacted]');
    out = out
      .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
      .replace(/\b(Mr|Mrs|Ms|Miss|Mx|Dr|Revd?|Fr|Sir)\.? [A-Z][\p{L}'’-]+/gu, '[a teacher]');
    if (sweepRe) for (const hit of out.match(sweepRe) ?? []) found.add(hit);
    return out;
  }

  return {
    mask,
    maskAs(text, focus, label) {
      const t = tokens.get(focus.id);
      const out = mask(text, focus);
      if (!t) return out;
      return out.replace(new RegExp(`\\{\\{${t}(\\.s)?\\}\\}`, 'g'), label);
    },
    restore(text) {
      return text.replace(
        /\{{1,2}\s*([PQ]\d+)(\.s)?\s*\}{1,2}|\[\[\s*([PQ]\d+)(\.s)?\s*\]\]/g,
        (hit, a, as, b, bs) => {
          const p = byToken.get(a ?? b);
          if (!p) return hit;
          return as || bs ? p.surname : knownAs(p);
        },
      );
    },
    token: (id) => tokens.get(id) ?? '',
    leaks: () => [...found],
  };
}
