import { db, newCycle, uid } from '../db';
import { DEFAULT_SETTINGS, rules, type Group, type Note, type Pupil, type Report } from '../types';

// Entirely fictional pupils, so the app can be explored before any real data goes in.
const P: [string, string, string, Pupil['gender']][] = [
  ['Barnaby', 'Barney', 'Ashcombe', 'm'],
  ['Ottilie', '', 'Farrow', 'f'],
  ['Kwame', '', 'Mensah-Lyle', 'm'],
  ['Henrietta', 'Hettie', 'Voss', 'f'],
  ['Rafael', 'Rafe', 'Quintrell', 'm'],
  ['Imogen', '', 'Thackwell', 'f'],
];

const LAST: string[] = [
  'Barney has had a term of two halves. Until half term his writing was hurried and thin, and I suspect the first draft was usually also the last; since then he has discovered what a paragraph is for, and his essay on the opening of Great Expectations was the best thing he has written for me. He talks well in class, sometimes before he has finished thinking. His target is simple enough: plan on paper before writing, every time, whether or not he feels he needs to.',
  'Ottilie reads more widely than anyone else in the set and it shows; her piece on Jane Eyre drew on a novel I had not set and had half forgotten. She is quiet in discussion, which is a pity, because when pressed she is usually right. Her summer examination was secure rather than spectacular, largely because she ran out of time on the final question. She should practise writing to the clock, and she should put her hand up once a lesson.',
  'Kwame is the most persistent questioner I teach, and the set is the better for it. He will not let a lazy reading of a poem pass, including mine. His written work has not yet caught up with his thinking: the ideas are there, but they arrive in the order he had them rather than the order a reader needs. He responded well when I asked him to redraft his comparison of the two war poems, and the second version was a full grade better. More of that, please.',
  'Hettie has worked steadily all year and her folder is a model of order. She is at her best when the task is clearly defined; she is less comfortable when asked for her own judgement, and tends to report what critics think rather than say which of them she believes. That is the next step. I should like her to end every essay next term with a sentence beginning "I think", and to mean it.',
  'Rafe is capable of excellent work and produced some of it in March, when his short story was read aloud to the set. The summer term has been less convincing: two preps arrived late and one did not arrive at all, and his examination script suggested revision begun the night before. He is good company in the classroom and nobody doubts his ability, least of all Rafe. He needs to hand in every piece on the day it is due; I shall be checking.',
  'Imogen joined the set in January and has made up the lost ground without fuss. She writes with a clarity that most of the set would envy, and her examination answer on Macbeth was the only one to notice that the question contained a trap. She is occasionally too cautious, hedging conclusions that she has in fact earned. She should trust her argument and state it in the first line.',
];

const NOTES: string[][] = [
  ['Brought in his great-grandfather\'s letters from the Front for the war poetry lesson; held the room for ten minutes.', 'Essay plan done properly for once (Of Mice and Men). Result: 17/25, his best.', 'Still calls out. Twice asked to wait this week.'],
  ['Volunteered an answer unprompted on Tuesday. First time this term.', 'Timed essay: finished with four minutes to spare. 21/25.', 'Lent Kwame her notes when he was off; did not mention it, he told me.'],
  ['Challenged the study guide on a line of "Exposure" and was right; the guide misquotes the poem.', 'Redrafted his unseen poetry answer without being asked.', 'Structure still wanders in timed conditions. 15/25 on the test.'],
  ['Ended her Of Mice and Men essay with "I think Steinbeck pities Curley\'s wife but does not excuse her". Progress.', 'Organised the set\'s quotation cards and shared them.'],
  ['All preps in on time until week 9; then two late.', 'Brilliant in the debate on whether George was right; spoke without notes for three minutes.', 'Test 12/25. Had not reread the novel at all.'],
  ['Opening line of her essay on Lennie stated her argument outright. Told her so.', 'Has started helping Barney with his plans; he listens to her.'],
];

const GRADES: [string, string][] = [['B', '2'], ['A', '1'], ['B', '2'], ['A', '1'], ['C', '3'], ['A', '1']];

// Each pupil's grades in the subjects above, as on an iSAMS grade summary:
// preparation, participation, behaviour, attainment; 1 is best, 5 the weakest.
const SHEET: number[][][] = [
  [[2, 2, 2, 2], [2, 1, 2, 2], [3, 3, 3, 3], [3, 2, 4, 4]],
  [[1, 2, 1, 2], [1, 3, 1, 1], [1, 3, 1, 2], [2, 3, 2, 2]],
  [[2, 2, 2, 3], [3, 2, 2, 3], [2, 1, 2, 2], [2, 2, 2, 3]],
  [[1, 2, 1, 2], [1, 2, 1, 1], [1, 3, 1, 3], [1, 2, 1, 2]],
  [[3, 2, 3, 3], [4, 2, 3, 3], [3, 2, 3, 2], [4, 2, 4, 4]],
  [[1, 2, 1, 1], [1, 2, 1, 1], [1, 2, 1, 2], [2, 3, 2, 2]],
];

const OTHERS: [string, string][] = [
  ['Mathematics', 'has had a secure term. Algebra is now a strength and the half-term test was the best of the year so far. Presentation of working needs care; marks are being lost to arithmetic slips that a tidy layout would catch.'],
  ['History', 'argues with real conviction and the essay on the causes of the First World War was a pleasure to mark. Reading beyond the textbook remains thin, and a history book over the holiday would do more than anything else to lift the next grade.'],
  ['Chemistry', 'is a careful practical scientist and a reliable partner at the bench. Written explanations are sometimes a list of facts rather than an argument; practising six-mark questions will help.'],
  ['French', 'speaks with growing confidence and is willing to make mistakes aloud, which is exactly right. Vocabulary learning is uneven from week to week and the tests show it.'],
];

export async function loadDemo() {
  const pupils: Pupil[] = P.map(([forename, preferred, surname, gender], i) => ({
    id: uid(), isamsId: `DEMO${100 + i}`, forename, preferred, surname, gender, genderSrc: 'file', year: '9', form: '9B', house: 'Larkrise',
  }));
  const subject: Group = { id: uid(), name: '9E2 (demo)', kind: 'subject', subject: 'English', pupilIds: pupils.map((p) => p.id) };
  const tutor: Group = { id: uid(), name: '9B tutor group (demo)', kind: 'tutor', subject: '', pupilIds: pupils.slice(0, 3).map((p) => p.id) };
  const house: Group = { id: uid(), name: 'Larkrise Year 9 (demo)', kind: 'house', subject: '', pupilIds: pupils.slice(3).map((p) => p.id) };
  // The full template, with the grade headings these reports carry and an example of guidance for drafts.
  const full = rules(DEFAULT_SETTINGS.templates.find((t) => t.id === 'full')?.limits);
  const limits = { ...full, subject: { ...full.subject, grades: 'Attainment, Effort', guidance: 'Cover reading and writing; mention spoken work where the notes allow.' } };
  const past = newCycle('Summer 2026 (demo)', '2026-07-01', false, limits);
  const now = newCycle('Michaelmas 2026 (demo)', '2026-12-10', true, limits);
  const base = { aiDraft: '', query: '', copied: false, updatedAt: Date.now() };
  const reports: Report[] = [];
  const notes: Note[] = [];
  pupils.forEach((p, i) => {
    reports.push({
      ...base, id: uid(), cycleId: past.id, pupilId: p.id, groupId: subject.id, kind: 'subject', subject: 'English',
      author: 'Me', mine: true, grades: { Attainment: i % 2 ? 'A' : 'B', Effort: i === 4 ? '3' : '2' }, text: LAST[i], status: 'final', copied: true,
    });
    reports.push({
      ...base, id: uid(), cycleId: now.id, pupilId: p.id, groupId: subject.id, kind: 'subject', subject: 'English',
      author: 'Me', mine: true, grades: { Attainment: GRADES[i][0], Effort: GRADES[i][1] }, text: '', status: 'todo',
    });
    OTHERS.forEach(([subj, text], j) =>
      reports.push({
        ...base, id: uid(), cycleId: now.id, pupilId: p.id, groupId: '', kind: 'subject', subject: subj, author: 'Colleague',
        mine: false, grades: Object.fromEntries(['Preparation', 'Participation', 'Behaviour', 'Attainment'].map((k, n) => [k, String(SHEET[i][j][n])])),
        text: `${p.preferred || p.forename} ${text}`, status: 'final', copied: true,
      }),
    );
    NOTES[i].forEach((text, j) =>
      notes.push({ id: uid(), pupilId: p.id, date: `2026-${j === 0 ? '09' : j === 1 ? '10' : '11'}-${10 + i + j}`, text, context: 'English' }),
    );
  });
  notes.push({ id: uid(), pupilId: pupils[0].id, date: '2026-11-20', text: 'Looked after a homesick new boy on the Year 9 trip without being asked.', context: 'Tutor' });
  notes.push({ id: uid(), pupilId: pupils[4].id, date: '2026-11-02', text: 'Captained the house junior football side; lost the final gracefully, organised the kit return himself.', context: 'House' });
  await db.transaction('rw', [db.pupils, db.groups, db.cycles, db.reports, db.notes], async () => {
    const cycles = await db.cycles.toArray();
    await db.cycles.bulkPut(cycles.map((c) => ({ ...c, current: false })));
    await db.pupils.bulkAdd(pupils);
    await db.groups.bulkAdd([subject, tutor, house]);
    await db.cycles.bulkAdd([past, now]);
    await db.reports.bulkAdd(reports);
    await db.notes.bulkAdd(notes);
  });
}

export async function removeDemo() {
  const pupils = (await db.pupils.toArray()).filter((p) => p.isamsId.startsWith('DEMO'));
  const ids = new Set(pupils.map((p) => p.id));
  await db.pupils.bulkDelete([...ids]);
  await db.reports.bulkDelete((await db.reports.toArray()).filter((r) => ids.has(r.pupilId)).map((r) => r.id));
  await db.notes.bulkDelete((await db.notes.toArray()).filter((n) => ids.has(n.pupilId)).map((n) => n.id));
  await db.groups.bulkDelete((await db.groups.toArray()).filter((g) => g.name.includes('(demo)')).map((g) => g.id));
  await db.cycles.bulkDelete((await db.cycles.toArray()).filter((c) => c.name.includes('(demo)')).map((c) => c.id));
}
