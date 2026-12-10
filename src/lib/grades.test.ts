import { describe, expect, it } from 'vitest';
import { analyse, chosen, gridText, looksLikeGradeSheet, namesIn, parseGradeSheet, tidySubject } from './grades';
import type { Pupil } from '../types';

// The shape of a pupil's grade summary as copied from iSAMS; teacher codes are made up.
const SAMPLE = `Report Type ART (3W/AR)
By: TeacherA
03 Dec '26 [17:50]
\t

Preparation: 2
Participation: 3
Behaviour: 3
Attainment Grade: 3
Report Type BIOLOGY (3W/BI)
By: TeacherB
27 Nov '26 [13:51]
\t

Preparation: 2
Participation: 3
Behaviour: 2
Attainment Grade: 4
Report Type CHEMISTRY (3W/CH)
By: TeacherC
07 Dec '26 [22:08]
\t

Preparation: 2
Participation: 3
Behaviour: 2
Attainment Grade: 3
Report Type CLASSICAL CIVILISATION (3B/CC)
By: TeacherD
03 Dec '26 [09:41]
\t

Preparation: 4
Participation: 4
Behaviour: 4
Attainment Grade: 3
Report Type COMPUTER SCIENCE (3W/CS)
By: TeacherE
02 Dec '26 [15:27]
\t

Preparation: 1
Participation: 2
Behaviour: 2
Attainment Grade: 3
Report Type DESIGN TECHNOLOGY (3W/DT)
By: TeacherF
30 Nov '26 [12:46]
\t

Preparation: 2
Participation: 3
Behaviour: 2
Attainment Grade: 3
Report Type DRAMA (3W/DR)
By: TeacherG
02 Dec '26 [13:02]
\t

Preparation: 2
Participation: 3
Behaviour: 2
Attainment Grade: 3
Report Type ENGLISH (3EN/JOP)
By: TeacherH
03 Dec '26 [09:29]
\t

Preparation: 2
Participation: 3
Behaviour: 2
Attainment Grade: 3
Report Type FOOD SCIENCE (3W/FS)
By: TeacherI
02 Dec '26 [09:56]
\t

Preparation: 2
Participation: 3
Behaviour: 3
Attainment Grade: 3
Report Type GEOGRAPHY (3W/GE)
By: TeacherJ
07 Dec '26 [08:49]
\t

Preparation: 3
Participation: 3
Behaviour: 3
Attainment Grade: 3
Report Type HISTORY (3W/HI)
By: TeacherK
04 Dec '26 [09:08]
\t

Preparation: 3
Participation: 3
Behaviour: 3
Attainment Grade: 3
Report Type MATHEMATICS (3MA/AHS)
By: TeacherL
03 Dec '26 [19:02]
\t

Preparation: 3
Participation: 3
Behaviour: 2
Attainment Grade: 3
Report Type MUSIC (3W/MU)
By: TeacherM
03 Dec '26 [21:09]
\t

Preparation: 2
Participation: 3
Behaviour: 3
Attainment Grade: 3
Report Type PHYSICS (3W/PH)
By: TeacherN
03 Dec '26 [21:44]
\t

Preparation: 2
Participation: 3
Behaviour: 1
Attainment Grade: 2
Report Type PSHE (3W/PSHE)
By: TeacherF
30 Nov '26 [12:46]
\t

Preparation for Learning: 2
Participation in Learning: 3
Behaviour for Learning: 2
Report Type RELIGIOUS STUDIES (3W/RS)
By: TeacherO
02 Dec '26 [10:16]
\t

Preparation: 2
Participation: 2
Behaviour: 2
Attainment Grade: 2
Report Type SPANISH (3A/SPB)
By: TeacherP
03 Dec '26 [15:54]
\t

Preparation: 2
Participation: 2
Behaviour: 2
Attainment Grade: 3`;

describe('iSAMS grade summary', () => {
  it('reads every subject with its teacher, set and grades', () => {
    const rows = parseGradeSheet(SAMPLE);
    expect(rows).toHaveLength(17);
    expect(rows[0]).toEqual({
      subject: 'Art', set: '3W/AR', author: 'TeacherA', date: "03 Dec '26 [17:50]",
      grades: { Preparation: '2', Participation: '3', Behaviour: '3', Attainment: '3' },
    });
    expect(rows.map((r) => r.subject)).toContain('Classical Civilisation');
    // PSHE's longer labels land in the same columns as everyone else's.
    expect(rows.find((r) => r.subject === 'PSHE')?.grades).toEqual({ Preparation: '2', Participation: '3', Behaviour: '2' });
  });

  it('copes with labels and values in separate cells', () => {
    const rows = parseGradeSheet('Report Type\tSPANISH (3A/SPB)\nBy:\tTeacherP\nPreparation:\t2\nAttainment Grade:\t3');
    expect(rows).toEqual([{ subject: 'Spanish', set: '3A/SPB', author: 'TeacherP', date: '', grades: { Preparation: '2', Attainment: '3' } }]);
  });

  it('keeps two sets of one subject apart', () => {
    const rows = parseGradeSheet('Report Type ENGLISH (3EN/A)\nAttainment Grade: 3\nReport Type ENGLISH (3EN/B)\nAttainment Grade: 2');
    expect(rows.map((r) => r.subject)).toEqual(['English (3EN/A)', 'English (3EN/B)']);
  });

  it('tidies subject names', () => {
    expect(tidySubject('DESIGN TECHNOLOGY')).toBe('Design Technology');
    expect(tidySubject('PSHE')).toBe('PSHE');
    expect(tidySubject('HISTORY OF ART')).toBe('History of Art');
    expect(tidySubject('Further Maths')).toBe('Further Maths');
  });

  it('picks the strongest subject and the one needing support', () => {
    const a = analyse(parseGradeSheet(SAMPLE));
    expect(a.picked).toEqual(['+:physics', '-:classical civilisation']);
    const [best, worst] = chosen(a);
    expect(best.text).toBe('Physics: attainment 2 (usually 3); behaviour 1 (the best in any subject)');
    expect(worst.text).toBe('Classical Civilisation: 4 for preparation, participation and behaviour (the weakest in any subject)');
    const texts = a.headlines.map((h) => h.text);
    expect(texts).toContain('Religious Studies: 2 in every area (usually 3 for participation and attainment)');
    expect(texts).toContain('Biology: attainment 4 (the weakest in any subject)');
    expect(texts).toContain('Participation is the weakest area across subjects: mostly 3s (13 of 17), where preparation and behaviour are mostly 2s');
    // Even grades are not headlines, and PSHE (no attainment grade) is not offered as a best subject.
    expect(texts.join(' ')).not.toMatch(/Geography|History|PSHE/);
  });

  it('says so when nothing stands out, and ignores grades on another scale', () => {
    const even = analyse(parseGradeSheet('Report Type ART (A)\nEffort: 3\nAttainment: 3\nReport Type MUSIC (B)\nEffort: 3\nAttainment: 3'));
    expect(even.headlines).toEqual([]);
    expect(even.note).toBe('Nothing stands out: mostly 3s across 2 subjects.');
    const gcse = analyse(parseGradeSheet('Report Type ART (A)\nEffort: 2\nAttainment: 7\nReport Type MUSIC (B)\nEffort: 1\nAttainment: 4'));
    expect(gcse.usable).toEqual(['Effort']);
    const letters = analyse(parseGradeSheet('Report Type ART (A)\nAttainment: B'));
    expect(letters.note).toMatch(/not on the 1 to 5 scale|None of these/);
  });

  it('lets the teacher choose other headlines', () => {
    const a = analyse(parseGradeSheet(SAMPLE));
    expect(chosen(a, ['-habit:participation', '+:religious studies', 'gone']).map((h) => h.id)).toEqual(['-habit:participation', '+:religious studies']);
  });

  it('lays the grades out on one line for the prompt', () => {
    const rows = parseGradeSheet(SAMPLE);
    const a = analyse(rows);
    expect(gridText(rows.slice(0, 2), a.keys)).toBe('Art 2/3/3/3; Biology 2/3/2/4');
    expect(gridText(rows.filter((r) => r.subject === 'PSHE'), a.keys)).toBe('PSHE 2/3/2/-');
  });

  it('recognises a grade summary pasted in the wrong place, and names in it', () => {
    expect(looksLikeGradeSheet(SAMPLE)).toBe(true);
    expect(looksLikeGradeSheet('School ID\tForename\tSurname\n1\tAnna\tBell')).toBe(false);
    const p = (forename: string, surname: string): Pupil => ({ id: surname, isamsId: '', forename, preferred: '', surname, gender: 'f', year: '', form: '', house: '' });
    expect(namesIn('Bell, Anna (3W)\n' + SAMPLE, [p('Anna', 'Bell'), p('Cara', 'Dunn')]).map((x) => x.id)).toEqual(['Bell']);
  });
});

describe('grades in the drafting prompt', () => {
  it('gives the tutor draft every subject on one line and the picked headlines', async () => {
    const { buildPrompt } = await import('./prompt');
    const { DEFAULT_SETTINGS } = await import('../types');
    const pupil: Pupil = { id: 'a', isamsId: '', forename: 'Anna', preferred: '', surname: 'Bell', gender: 'f', year: '9', form: '', house: '' };
    const rows = parseGradeSheet(SAMPLE);
    const a = analyse(rows);
    const { prompt } = buildPrompt({
      kind: 'tutor', subject: '', cycleName: 'Michaelmas 2026', limit: { unit: 'chars', max: 1500 }, voice: DEFAULT_SETTINGS.voice,
      fingerprint: [], exemplars: [], lessons: [], everyone: [pupil], hideWords: '',
      briefs: [{
        pupil, grades: {}, notes: [], previous: [], others: [],
        grid: { keys: a.keys, text: gridText(rows, a.keys) },
        headlines: chosen(a).map((h) => `${h.tone === 'strength' ? 'Strength' : 'Needs support'}: ${h.text}`),
      }],
    });
    expect(prompt).toContain('Grades in every subject this cycle, as Preparation/Participation/Behaviour/Attainment (1 is the best grade, 5 the weakest): Art 2/3/3/3; Biology 2/3/2/4;');
    expect(prompt).toContain('- Strength: Physics: attainment 2 (usually 3); behaviour 1 (the best in any subject)');
    expect(prompt).toContain('- Needs support: Classical Civilisation:');
    expect(prompt).toContain('without quoting grade numbers');
  });
});
