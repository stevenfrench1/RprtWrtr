import type { Gender, Pupil } from '../types';

// Forenames common in British schools. Anything not listed, and anything on the
// either-way list, is left for the teacher to decide; the app never guesses there.
const MALE =
  'aaron adam adrian aidan aiden alan albert albie alexander alfie alfred ali alistair alasdair andrew angus anthony archie archibald arlo arthur austin barnaby bartholomew ben benedict benjamin bertie blake bobby bradley brandon brian bruno caleb callum cameron caspar casper cedric charles christian christopher cian claude clement cody cole colin connor conor cosmo craig crispin cyrus daniel david declan dexter digby dominic douglas duncan dylan edmund edward edwin eli elijah elliot elliott emmanuel eric ethan euan ewan evan fabian felix fergus finlay finley finn fletcher francis frederick freddie gabriel gareth george gerald giles gordon graham gregory gus guy hamish harold harrison harry harvey hector henry horatio hugh hugo humphrey ian ibrahim inigo isaac ivan ivo jack jacob jago jake james jasper jeremy joel john johnny jonathan jonty joseph joshua josh julian justin kai keith kenneth kevin kieran kwame laurence lawrence leo leon leonard lewis liam linus lloyd lochlan logan lorcan louis luca lucas luke magnus malcolm marcus mark martin mason matthew maximilian michael miles milo mohammed mohammad muhammad monty mungo nathan nathaniel ned neil nicholas noah noel oliver ollie omar orlando oscar otto owen patrick paul percy peter philip piers rafael rafferty ralph raphael raymond reuben rhys richard robert roderick roger rohan ronan rory ross rufus rupert russell ryan samuel sebastian seth sean simon solomon stanley stephen steven stuart tarquin theo theodore thomas timothy tobias toby tom tristan tyler victor vincent walter wilfred wilfrid william xavier yusuf zachary zac zak';
const FEMALE =
  'abigail ada adelaide agnes aisha alba alexandra alice alicia amber amelia amelie amy anastasia angela anna annabel annabelle anne antonia arabella aria athena audrey aurelia aurora ava beatrice beatrix bella beth bethany bonnie bridget bryony camilla carys catherine cecilia cecily celia charlotte chloe clara clare claire clementine constance cordelia cressida daisy daphne darcey darcy delilah diana dorothy edith eleanor elena eliza elizabeth ella ellen ellie eloise elsie emilia emily emma erin esme esther eva eve evelyn evie faith fatima felicity fiona flora florence freya gabriella gemma georgia georgina grace gwendolyn hannah harriet hattie heidi helen helena henrietta hermione holly honor hope imogen india ines iona iris isabel isabella isabelle isla isobel ivy jane jasmine jemima jennifer jessica joanna josephine julia juliet katherine kate katie kitty lara laura layla leah lila lily lola lottie louisa louise lucia lucinda lucy lydia mabel madeleine maisie margaret maria marianne martha mary matilda maya megan mia millicent millie miranda molly nancy naomi natalie natasha nell niamh nina olivia ophelia orla ottilie penelope perdita philippa phoebe pippa polly poppy primrose priya rachel rebecca rosa rosalind rosamund rose rosemary rosie ruby ruth saffron sarah scarlett serena sienna sophia sophie stella susannah tabitha tallulah tamsin thea theodora tilly victoria violet willow winifred xanthe yasmin zara zoe';
const EITHER =
  'alex ash ashley avery bailey billie billy blair cameron casey charlie chris dakota dana darcy drew eden ellis emerson finley frankie gray harley harper hayden jamie jay jesse jess jo jordan jude jules kit lee lesley leslie lindsay logan max morgan nico nicky noor pat quinn reese remi remy riley robin rowan sam sandy sasha sidney sky skye stevie sydney taylor toni val';

const set = (s: string) => new Set(s.split(' '));
const either = set(EITHER);
const male = new Set([...set(MALE)].filter((n) => !either.has(n)));
const female = new Set([...set(FEMALE)].filter((n) => !either.has(n)));

const key = (name: string) =>
  name.trim().split(/[\s-]/)[0].normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export interface Guess {
  gender: Gender;
  /** 'assumed' = one clear reading; 'ambiguous' = used both ways; 'unknown' = not on the list. */
  basis: 'assumed' | 'ambiguous' | 'unknown';
}

export function guessGender(forename: string, preferred = ''): Guess {
  const f = key(forename);
  if (either.has(f)) return { gender: 'x', basis: 'ambiguous' };
  if (male.has(f)) return { gender: 'm', basis: 'assumed' };
  if (female.has(f)) return { gender: 'f', basis: 'assumed' };
  const p = key(preferred);
  if (p && either.has(p)) return { gender: 'x', basis: 'ambiguous' };
  if (p && male.has(p)) return { gender: 'm', basis: 'assumed' };
  if (p && female.has(p)) return { gender: 'f', basis: 'assumed' };
  return { gender: 'x', basis: 'unknown' };
}

export const isForename = (word: string) => {
  const k = key(word);
  return male.has(k) || female.has(k) || either.has(k);
};

export type PronounState = 'confirmed' | 'assumed' | 'unset';

/** Whether a pupil's pronouns came from the school or the teacher, were assumed from the name, or are not set. */
export function pronounState(p: Pick<Pupil, 'gender' | 'genderSrc'>): PronounState {
  if (p.genderSrc === 'assumed') return 'assumed';
  if (p.gender === 'x' && p.genderSrc !== 'confirmed' && p.genderSrc !== 'file') return 'unset';
  return 'confirmed';
}

/** Fill in pronouns from the name where nothing better is known. Returns true if it changed anything. */
export function assumeIfUnset(p: Pupil): boolean {
  if (pronounState(p) !== 'unset') return false;
  const g = guessGender(p.forename, p.preferred);
  if (g.basis !== 'assumed') return false;
  p.gender = g.gender;
  p.genderSrc = 'assumed';
  return true;
}

/**
 * Apply pronouns arriving with an import. A choice the teacher has confirmed by
 * hand is kept whatever the file says; otherwise the file wins over a guess.
 */
export function applyImportedGender(p: Pupil, gender: Gender | '', byHand = false) {
  if (!gender) return;
  if (byHand) {
    p.gender = gender;
    p.genderSrc = 'confirmed';
  } else if (p.genderSrc !== 'confirmed') {
    p.gender = gender;
    p.genderSrc = 'file';
  }
}
