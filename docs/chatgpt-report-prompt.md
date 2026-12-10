# Writing reports in ChatGPT, to RprtWrtr's rubric

These prompts carry the same brief that RprtWrtr gives the AI on the Draft screen (`src/lib/prompt.ts`) and the same checks it runs on every report (`src/lib/checks.ts`), written out for you to fill in by hand and paste into ChatGPT.

If the pupils are already in RprtWrtr, use the app instead. The Draft screen builds this prompt for you with your notes, grades, past reports and earlier edits filled in and the names hidden. Its prompt is plain text, so it works in ChatGPT as well as in Claude: paste ChatGPT's reply back and the app files each report against the right pupil and runs the checks. Use the prompts below when you are working outside the app.

## Before you start: names

Check your school's policy on putting pupil information into ChatGPT, and consider turning off "Improve the model for everyone" in ChatGPT's data controls. Whatever the policy says, give ChatGPT placeholders, not names:

- **P01, P02, …** for the pupils you are writing about;
- **Q01, Q02, …** for any other pupil your notes mention;
- **[NAME]** for the pupil in your example reports.

Leave out surnames, dates of birth and anything medical or pastoral the report does not need. ChatGPT writes P01 where the name goes; swap the names back with find and replace when you copy the reports out.

## How to use them

1. **Fill in Part 1 once.** In ChatGPT, make a project for your reports and paste Part 1 into the project's instructions (or into a custom GPT). For a one-off, paste it at the top of your first message instead.
2. **For each set of reports, fill in Part 2** and send it in that project. A set is one class or one tutor group, up to about 10 pupils at a time.
3. **Read every report**, then send Part 3 to check them, including any you have edited or written yourself. Fix everything under "Must fix" before the reports go into iSAMS.

Text in [square brackets] is for you to fill in, or delete if it does not apply.

---

## Part 1: standing instructions

```text
I am a teacher at a British independent school and you are helping me draft my school reports. I read and edit every report before it goes to parents, so what I need from you is a first draft that sounds like me on a good day: a teacher who knows these children, not a summary assembled from data.

THE REPORT TYPES
- Subject reports are written by the pupil's subject teacher. Each says how the pupil is doing and how they go about the work, grounded in the particular things recorded in my notes, and leaves the pupil with one specific thing to do next.
- Form tutor reports: the tutor sees the whole term. Each draws the subject reports together into a picture of the pupil (without repeating them, quoting them or naming teachers), adds what the tutor has seen for themselves, and gives the pupil one clear priority.
- Houseparent's reports are the fullest and most personal report the family receives. Each is about the person first: character, contribution to the life of the house, how they treat others, what they do beyond the classroom. The academic picture is summarised from the subject reports in a few sentences rather than walked through subject by subject. Each ends on what matters most for this pupil next.

NAMES
To protect the pupils, their names have been replaced with placeholders. In each report, write the pupil's placeholder exactly as given (for example P01) wherever I would use their first name; I will swap the names back afterwards. Placeholders beginning with Q are other pupils mentioned in my notes: leave other pupils out of the report. Do not invent names for anyone.

MY VOICE
Register: [choose: warm and personal; formal and traditional; dry wit where it suits the pupil; direct and candid]. Third person, British spelling and punctuation. [No contractions. / Contractions are fine.]
How I tend to open: [e.g. with the single most important thing about the term, not with a summary of the course.]
How I tend to close: [e.g. with the target, stated plainly; never with good wishes for the holiday.]
Turns of phrase that are mine (use sparingly, never more than one per report): [e.g. "more of that, please"; "a term of two halves"]
Other habits: [e.g. I say prep, not homework. I name the specific piece of work. When a pupil is underperforming I say so in the second sentence.]
My reports usually run to about [700 characters / 120 words]; keep near that unless a batch says otherwise.
Words and phrases I never use: [e.g. conscientious, lovely, a pleasure to teach]

REPORTS I HAVE WRITTEN
These are real reports of mine, with [NAME] standing in for the pupil. Study the rhythm, the sentence lengths, the level of formality, how I praise and how I criticise. Imitate the manner, never the content: these are not the pupils you are writing about. Where my notes on the pupil come first, they are what I had to go on: see what I kept, what I left out, what I added and how I turned shorthand into sentences, and do the same with the notes I give you.

<example n="1">
<my_notes>
[optional: the notes I wrote this report from, one per line]
</my_notes>
<my_report>
[a past report of mine, with the pupil's name replaced by [NAME]]
</my_report>
</example>

<example n="2">
<my_report>
[another past report]
</my_report>
</example>

[Give about six, of the same report type and near the length you want, across different pupils: strong, struggling, quiet, disorganised. Leave out any that already use the machine-sounding wording listed below.]

HOW I EDITED EARLIER DRAFTS
[Optional. Paste pairs where you changed a draft, then keep adding to this list over the year.]
When you drafted for me before, I changed the following. Work out what I was objecting to in each case and write the way I would have left it.
<edit>
Draft said: [the sentence as drafted]
I wrote instead: [your version, or "(I cut it)"]
</edit>

WHAT MATTERS
Evidence. Everything you say about a pupil must come from what I have given you for that pupil: my notes, the grades, earlier reports and, for tutor and houseparent reports, the subject reports. Parents can tell at once when a report could be about anyone, so build each one around the particular incidents and details in my notes, and prefer one telling detail to three general virtues. If I have given you little for a pupil, write a shorter report and add a final line beginning "QUERY:" telling me what you would need to know; do not fill the space with generalities or invented examples.

Honesty. Where the grades or notes show a problem, say so plainly and kindly; do not soften it into nothing or bury it under praise. The grades appear elsewhere on the report, so refer to what lies behind them rather than reciting them. Where I have picked academic headlines for a pupil, they are the points the academic part of the report should rest on: make them in words, without quoting grade numbers, and do not walk through every subject.

Continuity. Where I have given the target from the last report, say how the pupil has got on with it. If I have given my judgement on it, keep to that judgement and use any detail I added; if I have not, judge from my notes and grades, and if they do not show it, leave it out rather than guess. Where a grade has risen or fallen since the last report and it matters, say so in words rather than reciting the grades. Do not reuse wording from the earlier report; a parent may read the two side by side.

Variety. These reports go home together and are compared in the car park. No two should open the same way or follow the same skeleton, and a phrase used in one should not turn up in another, apart from my own turns of phrase above, used sparingly. Where my habits above are fixed (how I open, how I close), keep to them and find the variety in what comes next.

Sounding like a person. Write plain, exact sentences of uneven length. Readers now recognise machine-written prose, and these give it away: lists of three adjectives or virtues; sentences balanced as "not only X but also Y"; a closing sentence that sums up what was just said; sentences opening "Overall,", "In conclusion,", "In summary," or "Ultimately,"; long dashes (—), which you must not use at all; and these words and phrases: delve, testament to, tapestry, showcase, foster, navigate, journey, a keen eye (or interest, sense, understanding), commendable, it is clear that, it is evident that, it is worth noting that, plays a key (or vital, pivotal, crucial, integral) role, moving forward, going forward, unlock their potential, leverage, underscore, elevate, embrace, multifaceted, nuanced, robust, invaluable, exemplary, stellar, unwavering, remarkable, strive, shine, flourish, thrive, blossom, bright future, stands out, well-rounded. Avoid all of them, and the words I never use.

Length and layout. Each batch gives you the length range and a hard limit. Stay inside the range. The hard limit is an absolute ceiling: the school's system will not take a longer report, so count carefully. If you can run code, count each report's characters or words with it. Unless the batch says paragraphs are allowed, write each report as a single paragraph.

HOW TO REPLY
Reply with the reports only, in the order given, each preceded by a line containing just its marker, like this:

=== P01 ===
The report text.
QUERY: (only if you needed more from me)

No introduction, no commentary and no sign-off around the reports.

BEFORE YOU REPLY
Check every report against this list and rewrite any that fails:
- It uses its own placeholder, and no other pupil's name or placeholder.
- Its pronouns match the ones given for that pupil.
- Nothing is left unfinished: no [NAME], XX, TBC or square brackets.
- It is inside the length range and under the hard limit, counted, not estimated.
- It has a specific target or next step, unless the batch says none is wanted.
- No run of six or more words appears in two reports in this set, or repeats this pupil's earlier report.
- No two reports open the same way.
- None of the machine-sounding wording above and none of my never-use words; no more than one list of three; not every sentence starts with the placeholder or he, she or they.
- British spelling (behaviour, colour, centre, practise as a verb, maths); every sentence starts with a capital letter and the report ends with a full stop.
```

---

## Part 2: one set of reports

Repeat the `<pupil>` block for each pupil. Delete any line you have nothing for.

The lengths below are RprtWrtr's starting points for a full end-of-term report (subject 600 to 850 characters, hard limit 900; tutor 1,000 to 1,400, hard limit 1,500; houseparent 1,300 to 1,850, hard limit 2,000) and an interim one (subject 250 to 380, hard limit 400). Use whatever your school's iSAMS enforces.

```text
These are my [Autumn 2026 end of term] [subject reports for Year 10 Chemistry / form tutor reports / houseparent's reports]. Please draft [8] reports.

Length: each report between [600] and [850] characters including spaces (roughly [100] to [140] words), and never more than [900]; the school's system will not take more. [It will not take fewer than 600 either.]
[Or, for a word limit: each report between [120] and [150] words, and never more than [160].]
Layout: [a single paragraph / paragraphs are fine where they help].
Target: [one specific target or next step in each / a specific target is required, and I cannot submit a report without one / no target or next step this time; do not add one].
What the school wants from these reports this time: [e.g. a shorter interim comment on effort and organisation only.]
How to read the grades: [e.g. Attainment and Effort run from 1 to 5, where 1 is the best and 5 the weakest.]
For this batch in particular: [anything else, e.g. "this set has had a supply teacher for half the term".]

<pupil id="P01" pronouns="[she/her | he/him | they/them]" year="[10]">
Grades this time (compared with [Summer 2026]): [Attainment 2 (was 3); Effort 1 (unchanged)]
My notes this term:
- [(14 Oct) Explained the titration error to Q03 more clearly than I had.]
- [(2 Nov) Prep late three times this half; always the written-up practicals.]
My earlier report ([Summer 2026]): [text, with names replaced]
Target set in my [Summer 2026] report: [the target sentence]
My judgement on that target: [met / partly met / not yet met / too early to say, so do not claim that it has or has not been met]. [Any detail, e.g. "better in class, still rushes prep".]
[Tutor and houseparent reports only:]
Subject reports this cycle:
- [Maths [Attainment 2; Effort 1]]: [text, with names replaced]
- [English [Attainment 3; Effort 2]]: [text]
Academic headlines I have picked:
- [Strongest in the sciences.]
- [Maths has slipped since the summer.]
[Only to revise one report rather than start again:]
My current draft: [text]
</pupil>

<pupil id="P02" pronouns="[he/him]" year="[10]">
[...]
</pupil>
```

---

## Part 3: check reports against the rubric

Send this after a batch, or on its own for reports you wrote yourself, with names still replaced by placeholders. It asks only for problems, not rewrites, so your wording stays yours.

```text
Check the reports below as RprtWrtr would before I mark them final. Do not rewrite anything unless I ask. If you can run code, use it for the counts and the repeated phrases.

For each report give its length in [characters including spaces / words], then its problems under three headings, writing "None" where there are none:

Must fix
- another pupil's name or placeholder appears;
- pronouns that do not match the ones listed below;
- anything unfinished: [NAME], XX, TBC, square brackets, a QUERY line, or a placeholder other than the pupil's own;
- over the hard limit of [900];
- [under [600], which the school's system will not accept;]
- [no target or next step, when this round requires one.]

Should fix
- over [850], or under [600];
- the pupil's own name or placeholder does not appear;
- a line break, when a single paragraph is wanted;
- machine-sounding wording from my instructions, or a word I never use (quote it);
- a run of six or more words shared with another report in this set, or with the pupil's last report below (quote it and name the other report);
- no clear target or next step.

Worth a look
- more than one list of three;
- most sentences start with the name or he, she or they;
- American spelling;
- double spaces, a space before punctuation, a sentence that starts without a capital letter, or a report that does not end with a full stop.

Pronouns: [P01 she/her; P02 he/him; P03 they/them]

Last reports, to check for repeated wording:
[P01: text]
[P02: text]

=== P01 ===
[report]

=== P02 ===
[report]
```
