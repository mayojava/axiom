import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AgentEvent } from '../src/lib/types'
import { APPROVAL_LINE, NOTHING_TO_SAY, SAY, openingToSay, replyAloud, sentences } from '../src/lib/voice/say'

// ---------- sentences ----------

test('a sentence ends at a full stop, a question mark, an exclamation mark or an ellipsis', () => {
  assert.deepEqual(sentences('It rained. It poured! Did it stop? Maybe…'), ['It rained.', 'It poured!', 'Did it stop?', 'Maybe…'])
  assert.deepEqual(sentences('Wait... what? Really?!'), ['Wait...', 'what?', 'Really?!'])
})

test('closing quotes and brackets stay with their sentence', () => {
  assert.deepEqual(sentences('He said "stop." Then he left.'), ['He said "stop."', 'Then he left.'])
  assert.deepEqual(sentences('She asked “why?” Nobody knew.'), ['She asked “why?”', 'Nobody knew.'])
  assert.deepEqual(sentences('(It was late.) We left.'), ['(It was late.)', 'We left.'])
})

test('a full stop inside a number does not end a sentence', () => {
  assert.deepEqual(sentences('Pi is about 3.14 and e is 2.72. Both go on forever.'), ['Pi is about 3.14 and e is 2.72.', 'Both go on forever.'])
  assert.deepEqual(sentences('It costs $3.50 a litre.'), ['It costs $3.50 a litre.'])
})

test('a full stop after an abbreviation does not end a sentence', () => {
  assert.deepEqual(sentences('Use a fast one, e.g. an H100, i.e. a GPU, etc. and so on.'), ['Use a fast one, e.g. an H100, i.e. a GPU, etc. and so on.'])
  assert.deepEqual(sentences('Dr. Ade met Mr. Obi, Mrs. Obi, Ms. Eze and Prof. Sato on St. James.'), ['Dr. Ade met Mr. Obi, Mrs. Obi, Ms. Eze and Prof. Sato on St. James.'])
  assert.deepEqual(sentences('It was Lagos vs. Abuja. Lagos won.'), ['It was Lagos vs. Abuja.', 'Lagos won.'])
  assert.deepEqual(sentences('It opens at 9 a.m. and closes at 5 p.m. on Friday.'), ['It opens at 9 a.m. and closes at 5 p.m. on Friday.'])
})

test('a full stop after an initial does not end a sentence', () => {
  assert.deepEqual(sentences('J. K. Rowling wrote it. It sold well.'), ['J. K. Rowling wrote it.', 'It sold well.'])
  assert.deepEqual(sentences('The U.S. economy grew.'), ['The U.S. economy grew.'])
})

test('a short word is not taken for an abbreviation', () => {
  assert.deepEqual(sentences('No. It closed.'), ['No.', 'It closed.'])
  assert.deepEqual(sentences('Go on. Do it.'), ['Go on.', 'Do it.'])
})

test('text with no end mark is one sentence, and no text is none', () => {
  assert.deepEqual(sentences('no end mark here'), ['no end mark here'])
  assert.deepEqual(sentences(''), [])
  assert.deepEqual(sentences('  \n '), [])
})

test('a piece with no word or number in it is not a sentence: there is nothing in it to say', () => {
  assert.deepEqual(sentences('Saved it to notes.md. ✓'), ['Saved it to notes.md.'])
  assert.deepEqual(sentences('Done. — '), ['Done.'])
  assert.deepEqual(sentences('All set! Next step. (•)'), ['All set!', 'Next step.'])
  assert.deepEqual(sentences('✓'), [])
  assert.deepEqual(sentences('… … …'), [])
  assert.deepEqual(sentences('5. Très bien.'), ['5.', 'Très bien.'], 'a number alone, or a word in any alphabet, can be said')
})

test('an answer that ends in a lone sign is said without it', () => {
  assert.equal(openingToSay('Saved it to notes.md. ✓'), 'Saved it to notes.md.')
  assert.deepEqual(sentences(openingToSay('Done. ✓✓')), ['Done.'])
})

test('sentences come back without spaces at their ends, whatever the spacing was', () => {
  assert.deepEqual(sentences('  One.\n  Two.   Three.  '), ['One.', 'Two.', 'Three.'])
})

// ---------- what Axiom says ----------

test('the fixed lines', () => {
  assert.equal(NOTHING_TO_SAY, 'The answer is on screen.')
  assert.equal(APPROVAL_LINE, 'I need your OK on screen to continue.')
  assert.deepEqual(SAY, { sentences: 3, characters: 400 })
})

test('the sentence before a table is said, and the table is not', () => {
  const answer = [
    "It's 29 degrees and raining in Lagos, so take an umbrella.",
    '',
    '| Day | High | Rain |',
    '| --- | --- | --- |',
    '| Today | 29 | 80% |',
  ].join('\n')
  assert.equal(openingToSay(answer), "It's 29 degrees and raining in Lagos, so take an umbrella.")
})

test('a stat block is skipped, and bold marks and links are not read out', () => {
  const answer = [
    '```stat',
    '{"value": "$315 to $630", "label": "to rent an H100 for the job"}',
    '```',
    '',
    "Renting comes to about **$315 to $630**. That's roughly 210 hours on [an H100](https://example.com/h100).",
    '',
    '## Sources',
    '- [Lambda pricing](https://example.com/pricing)',
  ].join('\n')
  assert.equal(openingToSay(answer), "Renting comes to about $315 to $630. That's roughly 210 hours on an H100.")
})

test('an answer that is only a table gets the fixed line', () => {
  assert.equal(openingToSay('| Team | Points |\n| --- | --- |\n| Arsenal | 40 |'), NOTHING_TO_SAY)
  assert.equal(openingToSay('Team | Points\n--- | ---\nArsenal | 40'), NOTHING_TO_SAY)
})

test('everything that is not ordinary prose is skipped on the way to the first paragraph', () => {
  const answer = [
    '# Weather',
    '',
    '```python',
    'print("not this")',
    '```',
    '',
    '~~~compare',
    '{"not": "this"}',
    '~~~',
    '',
    '- not this bullet',
    '  nor the rest of it',
    '',
    '1. nor this step',
    '2) nor this one',
    '',
    '> nor this quote',
    'which runs on',
    '',
    '![a chart](chart.png)',
    '',
    '---',
    '',
    '    nor this indented code',
    '',
    'This is the answer.',
    '',
    'This is the second paragraph.',
  ].join('\n')
  assert.equal(openingToSay(answer), 'This is the answer.')
})

test('prose that runs straight into a list or a table stops there', () => {
  assert.equal(openingToSay('There are two ways to do it:\n- the quick way\n- the right way'), 'There are two ways to do it:')
  assert.equal(openingToSay('Here are the numbers.\n| a | b |\n| --- | --- |\n| 1 | 2 |'), 'Here are the numbers.')
})

test('an unclosed code block hides the rest of the answer', () => {
  assert.equal(openingToSay('```\nconst a = 1\n\nNot prose, still code.'), NOTHING_TO_SAY)
})

test('a heading underlined with equals signs is skipped, like any heading', () => {
  assert.equal(openingToSay('Weather today\n=============\n\nIt is warm.'), 'It is warm.')
  assert.equal(openingToSay('The weather\nin Lagos today\n===\nIt is warm.'), 'It is warm.', 'a heading on two lines, and prose right under it')
  assert.equal(openingToSay('Weather today\n==='), NOTHING_TO_SAY)
  assert.equal(openingToSay('It is warm in Lagos.\n===\nTake water.'), 'Take water.', 'even when it ends like a sentence: equals signs are never a rule')
})

test('a heading underlined with dashes is skipped too', () => {
  assert.equal(openingToSay('Weather today\n---\n\nIt is warm.'), 'It is warm.')
  assert.equal(openingToSay('The weather\nin Lagos today\n-----\nIt is warm.'), 'It is warm.', 'a heading on two lines, and prose right under it')
  assert.equal(openingToSay('What is DNS?\n---\nIt is the phone book of the internet.'), 'It is the phone book of the internet.', 'a question is a title')
  assert.equal(openingToSay('**Weather today**\n---'), NOTHING_TO_SAY)
})

test('a finished sentence over a line of dashes is still said: it is the answer, with a rule drawn under it', () => {
  assert.equal(openingToSay('It is 29 degrees in Lagos.\n---\nThe week ahead is on screen.'), 'It is 29 degrees in Lagos.')
  assert.equal(openingToSay('**Yes, it is warm!**\n---\nThe week ahead is on screen.'), 'Yes, it is warm!', 'the marks around a sentence do not hide its end')
  assert.equal(openingToSay('It is 29 degrees\nin Lagos today.\n---\nTake water.'), 'It is 29 degrees in Lagos today.', 'on two lines: the last one shows it is finished')
})

test('markdown is stripped from what is said', () => {
  assert.equal(openingToSay('It is **bold**, *slanted*, __strong__, _soft_ and ~~gone~~.'), 'It is bold, slanted, strong, soft and gone.')
  assert.equal(openingToSay('Run `npm test` and read <b>the</b> output<br/>.'), 'Run npm test and read the output.')
  assert.equal(openingToSay('See [the docs](https://example.com/a_b) and [this one][ref].'), 'See the docs and this one.')
  assert.equal(openingToSay('It is on the site (https://example.com/page) today.'), 'It is on the site today.')
  assert.equal(openingToSay('Read more at https://example.com/a?b=1. It is free.'), 'Read more at. It is free.')
  assert.equal(openingToSay('The mail is at <https://example.com> now [1].'), 'The mail is at now.')
  assert.equal(openingToSay('Here it is ![a chart](chart.png) at last.'), 'Here it is at last.')
})

test('underscores inside a name are not marks', () => {
  assert.equal(openingToSay('Set max_tokens and top_p first.'), 'Set max_tokens and top_p first.')
})

test('a paragraph written on several lines is read as one', () => {
  assert.equal(openingToSay('It is raining\nin Lagos today.\nTake an umbrella.'), 'It is raining in Lagos today. Take an umbrella.')
})

test('at most three sentences are said', () => {
  assert.equal(openingToSay('One. Two. Three. Four. Five.'), 'One. Two. Three.')
})

test('at most 400 characters are said, in whole sentences', () => {
  const first = `${'a'.repeat(198)}.`
  const second = `${'b'.repeat(198)}.`
  assert.equal(`${first} ${second}`.length, 399)
  assert.equal(openingToSay(`${first} ${second} Short.`), `${first} ${second}`, 'a third sentence that would pass 400 is left out')
  assert.equal(openingToSay(`${first} ${'b'.repeat(200)}. Short.`), first, 'a sentence that would pass 400 is left out, and so is what follows it')
})

test('a first sentence that is too long is cut at the last whole word that fits', () => {
  const long = `${Array.from({ length: 90 }, (_, index) => `word${index}`).join(' ')}.`
  assert.ok(long.length > 400)
  const said = openingToSay(long)
  assert.ok(said.length <= 400 && said.length > 380, `${said.length}`)
  assert.ok(long.startsWith(said))
  assert.equal(long[said.length], ' ', 'the cut falls between two words')
  assert.match(said, /word\d+$/)
})

test('with nothing to say, the fixed line is said', () => {
  assert.equal(openingToSay(''), NOTHING_TO_SAY)
  assert.equal(openingToSay('   \n\n '), NOTHING_TO_SAY)
  assert.equal(openingToSay('https://example.com/only-a-link'), NOTHING_TO_SAY)
  assert.equal(openingToSay('***'), NOTHING_TO_SAY)
  assert.equal(openingToSay('a'.repeat(500)), NOTHING_TO_SAY, 'one endless word cannot be cut between words')
})

test('a paragraph with nothing to say is passed over for the next one', () => {
  assert.equal(openingToSay('https://example.com/a-link\n\nIt is raining.'), 'It is raining.')
})

// ---------- which of a turn's events are said ----------

test('the answer to a spoken message is said: its opening, not the whole of it', () => {
  const news: AgentEvent[] = [{ type: 'answer', text: 'It is 29 degrees in Lagos.\n\n| Day | High |\n|---|---|\n| Mon | 29 |' }, { type: 'done', steps: 1, ms: 900, tokens: 120 }]
  assert.equal(replyAloud(news, true, false), 'It is 29 degrees in Lagos.')
})

test('each request for approval in a spoken turn is said, in Axiom’s fixed words', () => {
  const ask: AgentEvent = { type: 'approval_request', id: 'a1', name: 'write_file', args: { path: 'notes.md' } }
  assert.equal(replyAloud([ask], true, false), APPROVAL_LINE)
  assert.equal(replyAloud([ask, { ...ask, id: 'a2' }], true, false), `${APPROVAL_LINE} ${APPROVAL_LINE}`)
})

test('tool steps, results, images, errors and the end of a turn are not said', () => {
  const news: AgentEvent[] = [
    { type: 'tool_call', id: 't1', name: 'web_search', args: { query: 'weather' } },
    { type: 'tool_result', id: 't1', ok: true, preview: 'Sunny', ms: 40 },
    { type: 'image', file: 'banner.png' },
    { type: 'approval_result', id: 'a1', approved: true },
    { type: 'error', message: 'The model stopped.' },
    { type: 'done', steps: 2, ms: 900, tokens: 120 },
  ]
  assert.equal(replyAloud(news, true, false), '')
})

test('a typed turn is never said', () => {
  assert.equal(replyAloud([{ type: 'answer', text: 'Hello there.' }], false, false), '')
})

test('nothing is said while the microphone is open', () => {
  assert.equal(replyAloud([{ type: 'answer', text: 'Hello there.' }], true, true), '')
})

test('an answer with nothing to read aloud points at the screen', () => {
  assert.equal(replyAloud([{ type: 'answer', text: '```js\nconsole.log(1)\n```' }], true, false), NOTHING_TO_SAY)
})

test('with no news there is nothing to say', () => {
  assert.equal(replyAloud([], true, false), '')
})

// An answer written after the model server refused the conversation's pictures opens with a note
// (backend/app/agent/loop.py, without_pictures). It is a quote, so it is for the eye.
test('the note that an answer was written without its pictures is not read aloud; the answer is', () => {
  const note = '> The model server would not take this conversation with its pictures, so this answer was written without seeing them. It said: `Error code: 400 - cannot decode image \'garden\'`\n\n'
  assert.equal(openingToSay(`${note}It looks like a fern. Water it once a week.`), 'It looks like a fern. Water it once a week.')
  assert.equal(openingToSay(note), NOTHING_TO_SAY)
})
