import { db } from '../db';
import type { Pupil } from '../types';

/*
 * Brothers and sisters. Pupils who share a surname are suggested; the teacher confirms or rejects each pair by
 * hand. Parents of siblings read their reports side by side, so a confirmed sibling's reports must differ in
 * syntax, style, structure and focus: each sibling's draft is given a different shape, and the checks compare them.
 */

const plain = (s: string) => s.trim().toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ');
const firsts = (p: Pupil) => new Set([p.forename, p.preferred].map(plain).filter(Boolean));

/** The same child entered twice (same first name and surname), which is a duplicate record, not a sibling. */
const samePerson = (a: Pupil, b: Pupil) =>
  (!!a.isamsId.trim() && a.isamsId.trim() === b.isamsId.trim()) || [...firsts(a)].some((f) => firsts(b).has(f));

/** Every confirmed sibling of a pupil, from either side of the link. */
export function siblingIds(p: Pupil, pupils: Pupil[]): string[] {
  const out = new Set(p.siblings ?? []);
  for (const q of pupils) if (q.id !== p.id && q.siblings?.includes(p.id)) out.add(q.id);
  out.delete(p.id);
  return [...out];
}

export function siblingsOf(p: Pupil, pupils: Pupil[]): Pupil[] {
  const ids = new Set(siblingIds(p, pupils));
  return pupils.filter((q) => ids.has(q.id));
}

/** Pairs sharing a surname that have not been confirmed or rejected yet, surname by surname. */
export function suggestions(pupils: Pupil[]): [Pupil, Pupil][] {
  const by = new Map<string, Pupil[]>();
  for (const p of pupils) {
    const s = plain(p.surname);
    if (s.length > 1) by.set(s, [...(by.get(s) ?? []), p]);
  }
  const out: [Pupil, Pupil][] = [];
  for (const list of [...by.values()].filter((l) => l.length > 1)) {
    const sorted = [...list].sort((a, b) => (a.preferred || a.forename).localeCompare(b.preferred || b.forename));
    for (let i = 0; i < sorted.length; i++)
      for (let j = i + 1; j < sorted.length; j++) {
        const [a, b] = [sorted[i], sorted[j]];
        if (samePerson(a, b)) continue;
        const known = siblingIds(a, pupils).includes(b.id) || a.notSiblings?.includes(b.id) || b.notSiblings?.includes(a.id);
        if (!known) out.push([a, b]);
      }
  }
  return out.sort((x, y) => x[0].surname.localeCompare(y[0].surname));
}

/** The unconfirmed suggestions that involve one pupil. */
export const suggestionsFor = (p: Pupil, pupils: Pupil[]) =>
  suggestions(pupils).filter(([a, b]) => a.id === p.id || b.id === p.id).map(([a, b]) => (a.id === p.id ? b : a));

const add = (xs: string[] | undefined, id: string) => [...new Set([...(xs ?? []), id])];
const drop = (xs: string[] | undefined, id: string) => (xs ?? []).filter((x) => x !== id);

/** Record two pupils as siblings (or, with `yes` false, as not siblings), on both records. */
export async function setSiblings(a: Pupil, b: Pupil, yes: boolean) {
  await db.transaction('rw', db.pupils, async () => {
    for (const [x, y] of [[a, b], [b, a]] as const) {
      const cur = await db.pupils.get(x.id);
      if (!cur) continue;
      await db.pupils.update(x.id, yes
        ? { siblings: add(cur.siblings, y.id), notSiblings: drop(cur.notSiblings, y.id) }
        : { siblings: drop(cur.siblings, y.id), notSiblings: add(cur.notSiblings, y.id) });
    }
  });
}

/** A family: the pupil and every sibling linked to them, directly or through another sibling, eldest record first. */
export function family(p: Pupil, pupils: Pupil[]): Pupil[] {
  const byId = new Map(pupils.map((q) => [q.id, q]));
  const seen = new Set([p.id]);
  const queue = [p];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const id of siblingIds(cur, pupils))
      if (!seen.has(id) && byId.has(id)) {
        seen.add(id);
        queue.push(byId.get(id)!);
      }
  }
  return [...seen].map((id) => byId.get(id)!).sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Shapes for siblings' reports: each takes a different way in, a different order, a different sentence rhythm and
 * a different focus, all within the teacher's own voice. Siblings in one family never share a shape.
 */
export const SHAPES: { name: string; text: string }[] = [
  {
    name: 'moment first',
    text: 'Open with one specific moment from my notes, told concretely. Then the work and how they go about it, then character. Mostly longer sentences, with one very short sentence for emphasis. Lead with how they learn; end on the target as a plain instruction.',
  },
  {
    name: 'verdict first',
    text: 'Open with a short, plain verdict on the term in one sentence. Then who they are beyond the work and what they give to others, then the academic picture. Short, direct sentences; no semi-colons. Lead with character; fold the target into the last sentence rather than giving it a sentence of its own.',
  },
  {
    name: 'progress first',
    text: 'Open with how they have got on since last time: last time\'s target, or what has changed since the start of term. Then the evidence from grades and subject reports, then one personal detail. Varied sentences, with a colon-led sentence where it helps. Lead with progress over time; end looking ahead to next term.',
  },
  {
    name: 'others first',
    text: 'Open with something they have done for, or with, other people. Then conduct and attitude, then the work, building to the single most important next step. Measured, balanced sentences, some joined with semi-colons. Lead with relationships; end on encouragement tied to the target.',
  },
];

/** The shape a sibling's reports take: a different one for each child in the family, the same in every report. */
export function shapeFor(p: Pupil, pupils: Pupil[]): { name: string; text: string } | undefined {
  const fam = family(p, pupils);
  if (fam.length < 2) return undefined;
  // Start the family somewhere other than the first shape, so not every eldest child gets the same one.
  const seed = [...fam.map((x) => x.surname).join('')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  return SHAPES[(fam.findIndex((x) => x.id === p.id) + seed) % SHAPES.length];
}
