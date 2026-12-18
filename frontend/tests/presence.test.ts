import assert from 'node:assert/strict'
import { test } from 'node:test'
import { corePlace, describePresence, hasPendingApproval, impulseOf, newsSince, NOTHING_SEEN, subjectOf } from '../src/lib/core/presence'
import type { AgentEvent } from '../src/lib/types'

const call = (id: string, name: string, args: Record<string, unknown> = {}) => ({ type: 'tool_call' as const, id, name, args })
const result = (id: string) => ({ type: 'tool_result' as const, id, ok: true, preview: '', ms: 12 })
const request = (id: string, name: string) => ({ type: 'approval_request' as const, id, name, args: {} })
const verdict = (id: string) => ({ type: 'approval_result' as const, id, approved: true })
const turn = (...events: AgentEvent[]) => ({ user: 'a question', events })
const ready = { connection: 'open' as const, busy: false, modelReady: true, checking: false }
const copy = (input: Parameters<typeof describePresence>[0]) => {
  const { phase, label, detail } = describePresence(input)
  return [phase, label, detail]
}

// ---------- what the status says ----------

test('says it is connecting while the socket opens', () => {
  assert.deepEqual(copy({ ...ready, connection: 'connecting' }), ['offline', 'Connecting', 'Connecting to the agent server…'])
})

test('says the agent is offline once the socket has closed', () => {
  assert.deepEqual(copy({ ...ready, connection: 'closed' }), ['offline', 'Agent offline', 'Connecting to the agent server…'])
})

test('asks for approval while a request is unanswered', () => {
  const waiting = turn(call('a', 'write_file', { path: 'notes.md' }), request('a', 'write_file'))
  assert.deepEqual(copy({ ...ready, busy: true, turn: waiting }), ['waiting', 'Approval needed', 'Review the request in your conversation to continue.'])
})

test('stops waiting once the approval is answered', () => {
  const answered = turn(call('a', 'write_file', { path: 'notes.md' }), request('a', 'write_file'), verdict('a'))
  assert.deepEqual(copy({ ...ready, busy: true, turn: answered }), ['working', 'Intelligence active', 'Writing your file.'])
})

test('thinks when busy with no tool running', () => {
  assert.deepEqual(copy({ ...ready, busy: true, turn: turn() }), ['thinking', 'Thinking', 'Making the connections.'])
})

test('goes back to thinking once every tool has returned', () => {
  const finished = turn(call('a', 'web_search', { query: 'mlx' }), result('a'))
  assert.equal(describePresence({ ...ready, busy: true, turn: finished }).phase, 'thinking')
})

test('has a line for every tool the backend offers', () => {
  const lines = {
    web_search: 'Searching the web.',
    read_page: 'Reading the source.',
    live_scores: 'Checking scores and results.',
    generate_image: 'Creating your image.',
    list_dir: 'Exploring your workspace.',
    read_file: 'Reading your file.',
    write_file: 'Writing your file.',
    run_python: 'Running your code.',
    remember: 'Saving that to memory.',
    transcribe_audio: 'Transcribing your recording.',
  }
  for (const [name, line] of Object.entries(lines)) {
    assert.deepEqual(copy({ ...ready, busy: true, turn: turn(call('a', name)) }), ['working', 'Intelligence active', line])
  }
})

test('names what a running tool is acting on', () => {
  const searching = turn(call('a', 'web_search', { query: 'champions league scores today' }))
  const { phase, headline, subject } = describePresence({ ...ready, busy: true, turn: searching })
  assert.deepEqual([phase, headline, subject], ['working', 'Searching the web', 'champions league scores today'])
})

test('falls back to a general line for a tool it has no copy for', () => {
  const { detail, headline, subject } = describePresence({ ...ready, busy: true, turn: turn(call('a', 'some_new_tool')) })
  assert.deepEqual([detail, headline, subject], ['Working on your request.', 'Working on your request', ''])
})

test('a tool named like something every object has gets the general line too', () => {
  for (const name of ['toString', 'constructor', 'valueOf', 'hasOwnProperty', '__proto__']) {
    const { detail, headline } = describePresence({ ...ready, busy: true, turn: turn(call('a', name)) })
    assert.deepEqual([detail, headline], ['Working on your request.', 'Working on your request'], name)
  }
})

test('listens while the user records', () => {
  assert.deepEqual(copy({ ...ready, voice: 'recording' }), ['listening', 'Listening', 'Click Stop when you’re done.'])
})

test('says it is transcribing once the recording stops', () => {
  for (const voice of ['processing', 'transcribing'] as const) {
    assert.deepEqual(copy({ ...ready, voice }), ['thinking', 'Transcribing', 'Turning your voice into text.'])
  }
})

test('says it will send when you pause, when the recorder can hear one', () => {
  assert.deepEqual(copy({ ...ready, voice: 'recording', sendsOnPause: true }), ['listening', 'Listening', 'I’ll send when you pause.'])
})

test('counts down under Listening, and nowhere else', () => {
  assert.deepEqual(copy({ ...ready, voice: 'recording', sendsOnPause: true, countdown: 2 }), ['listening', 'Listening', 'Sending in 2… speak to keep going.'])
  assert.deepEqual(copy({ ...ready, voice: 'transcribing', sendsOnPause: true, countdown: 1 }), ['thinking', 'Transcribing', 'Turning your voice into text.'])
  assert.deepEqual(copy({ ...ready, sendsOnPause: true, countdown: 1 }), ['idle', 'Intelligence ready', 'Ready for your next move.'])
})

test('says it is checking while the first health check is out', () => {
  assert.deepEqual(copy({ ...ready, modelReady: false, checking: true }), ['offline', 'Checking services', 'Checking your local intelligence engine…'])
})

test('says the model is unavailable when it is down', () => {
  assert.deepEqual(copy({ ...ready, modelReady: false }), ['offline', 'Model not available', 'Open System status to check your model connection.'])
})

test('is ready when connected, idle and the model is up', () => {
  assert.deepEqual(describePresence(ready), {
    phase: 'idle',
    label: 'Intelligence ready',
    detail: 'Ready for your next move.',
    headline: 'Intelligence ready',
    subject: '',
  })
})

test('a running turn outranks a recording', () => {
  assert.equal(describePresence({ ...ready, busy: true, turn: turn(), voice: 'recording' }).phase, 'thinking')
})

test('a recording outranks a model that is down', () => {
  assert.equal(describePresence({ ...ready, modelReady: false, voice: 'recording' }).phase, 'listening')
})

test('a dropped connection outranks everything', () => {
  const everything = { ...ready, connection: 'closed' as const, busy: true, turn: turn(call('a', 'web_search')), voice: 'recording' as const }
  assert.equal(describePresence(everything).phase, 'offline')
})

// ---------- approvals ----------

test('an unanswered request is pending', () => {
  assert.equal(hasPendingApproval(turn(request('a', 'write_file'))), true)
})

test('an answered request is not pending', () => {
  assert.equal(hasPendingApproval(turn(request('a', 'write_file'), verdict('a'))), false)
})

test('no turn means nothing is pending', () => {
  assert.equal(hasPendingApproval(undefined), false)
})

// ---------- where the core is ----------

test('an empty conversation puts the core in the centre', () => {
  assert.equal(corePlace(0, false), 'centre')
})

test('a running turn puts the core in the turn', () => {
  assert.equal(corePlace(1, true), 'turn')
})

test('an idle conversation puts the core in the header', () => {
  assert.equal(corePlace(3, false), 'header')
})

test('a running turn whose working line has scrolled out of view puts the core in the header', () => {
  assert.equal(corePlace(1, true, false), 'header')
})

test('an empty conversation keeps the core in the centre, whatever was last seen of a working line', () => {
  assert.equal(corePlace(0, false, false), 'centre')
})

// ---------- what a tool is acting on ----------

test('shows a search query as it is', () => {
  assert.equal(subjectOf(call('a', 'web_search', { query: 'latest MLX release' })), 'latest MLX release')
})

test('shortens a page address to host and path', () => {
  assert.equal(subjectOf(call('a', 'read_page', { url: 'https://www.espn.com/soccer/scores/' })), 'espn.com/soccer/scores')
})

test('says today when a score check has no date', () => {
  assert.equal(subjectOf(call('a', 'live_scores', { league: 'ucl' })), 'ucl · today')
})

test('shows the date of a score check that has one', () => {
  assert.equal(subjectOf(call('a', 'live_scores', { league: 'ucl', date: 'yesterday' })), 'ucl · yesterday')
})

test('lists the workspace when no folder is given', () => {
  assert.equal(subjectOf(call('a', 'list_dir')), 'workspace')
})

test('shows the file being read, written or transcribed', () => {
  for (const name of ['read_file', 'write_file', 'transcribe_audio']) {
    assert.equal(subjectOf(call('a', name, { path: 'notes/mlx.md', content: 'the whole file' })), 'notes/mlx.md')
  }
})

test('shows the first line of code', () => {
  assert.equal(subjectOf(call('a', 'run_python', { code: '\nimport math\nprint(math.pi)' })), 'import math')
})

test('shows an image prompt and a remembered fact', () => {
  assert.equal(subjectOf(call('a', 'generate_image', { prompt: 'a podcast banner', width: 1500 })), 'a podcast banner')
  assert.equal(subjectOf(call('a', 'remember', { fact: 'Has finished the course' })), 'Has finished the course')
})

test('falls back to the first text argument of a tool it does not know', () => {
  assert.equal(subjectOf(call('a', 'some_new_tool', { depth: 3, topic: 'tides' })), 'tides')
})

test('collapses line breaks and runs of spaces', () => {
  assert.equal(subjectOf(call('a', 'web_search', { query: '  two\n\n words   here ' })), 'two words here')
})

test('cuts a long subject to 120 characters', () => {
  const subject = subjectOf(call('a', 'generate_image', { prompt: 'a'.repeat(300) }))
  assert.equal(subject.length, 120)
  assert.equal(subject.at(-1), '…')
})

test('gives no subject for arguments that are not text', () => {
  assert.equal(subjectOf(call('a', 'web_search', { query: 42 })), '')
  assert.equal(subjectOf(call('a', 'read_file', {})), '')
})

test('gives no subject when a tool call carries no arguments at all', () => {
  assert.equal(subjectOf({ name: 'web_search', args: undefined as unknown as Record<string, unknown> }), '')
  assert.equal(subjectOf({ name: 'some_new_tool', args: null as unknown as Record<string, unknown> }), '')
})

test('gives no subject when the arguments are a piece of text or a list instead of named values', () => {
  assert.equal(subjectOf({ name: 'some_new_tool', args: 'hello' as unknown as Record<string, unknown> }), '')
  assert.equal(subjectOf({ name: 'some_new_tool', args: ['tides', 'moon'] as unknown as Record<string, unknown> }), '')
  assert.equal(subjectOf({ name: 'web_search', args: 'hello' as unknown as Record<string, unknown> }), '')
})

// ---------- how hard an event hits the core ----------

test('rates an answer as the strongest impulse', () => {
  assert.equal(impulseOf({ type: 'answer', text: 'done' }), 1)
  assert.equal(impulseOf({ type: 'image', file: 'a.png' }), 0.8)
  assert.equal(impulseOf(call('a', 'web_search')), 0.6)
  assert.equal(impulseOf(request('a', 'write_file')), 0.5)
  assert.equal(impulseOf(result('a')), 0.45)
  assert.equal(impulseOf({ type: 'error', message: 'no' }), 0.3)
})

test('the end of a turn and an approval answer do not move the core', () => {
  assert.equal(impulseOf({ type: 'done', steps: 1, ms: 10, tokens: 5 }), 0)
  assert.equal(impulseOf(verdict('a')), 0)
})

// ---------- telling news from history ----------

const answer = { type: 'answer' as const, text: 'done' }
const done = { type: 'done' as const, steps: 1, ms: 10, tokens: 5 }

test('an event that arrives during a running turn is news', () => {
  const watching = { turns: 1, events: 0, live: true }
  const search = call('a', 'web_search')
  assert.deepEqual(newsSince(watching, [turn(search)], true), { news: [search], seen: { turns: 1, events: 1, live: true } })
})

test('only the events not seen before are news', () => {
  const search = call('a', 'web_search')
  const found = result('a')
  assert.deepEqual(newsSince({ turns: 1, events: 1, live: true }, [turn(search, found)], true).news, [found])
})

test('the answer that ends a turn is still news', () => {
  const search = call('a', 'web_search')
  const ended = newsSince({ turns: 1, events: 2, live: true }, [turn(search, result('a'), answer, done)], false)
  assert.deepEqual(ended, { news: [answer, done], seen: { turns: 1, events: 4, live: false } })
})

test('a conversation that is reopened is history, not news', () => {
  const saved = [turn(call('a', 'web_search'), result('a'), answer, done), turn(answer, done)]
  assert.deepEqual(newsSince(NOTHING_SEEN, saved, false), { news: [], seen: { turns: 2, events: 2, live: false } })
})

test('switching to another conversation is not news', () => {
  const other = [turn(answer, done), turn(call('a', 'web_search'), result('a'), answer, done)]
  assert.deepEqual(newsSince({ turns: 2, events: 1, live: false }, other, false).news, [])
})

test('a message just sent brings no news yet, and starts the watch', () => {
  const sent = newsSince({ turns: 1, events: 4, live: false }, [turn(answer, done), turn()], true)
  assert.deepEqual(sent, { news: [], seen: { turns: 2, events: 0, live: true } })
})

test('events are not news when the turn they belong to was never watched from its start', () => {
  assert.deepEqual(newsSince({ turns: 1, events: 0, live: true }, [turn(), turn(answer)], true).news, [])
})

test('an empty conversation has no news', () => {
  assert.deepEqual(newsSince(NOTHING_SEEN, [], false), { news: [], seen: NOTHING_SEEN })
  assert.deepEqual(newsSince({ turns: 3, events: 2, live: true }, [], false), { news: [], seen: NOTHING_SEEN })
})

// ---------- speaking ----------

test('says it is speaking while the answer is read aloud', () => {
  assert.deepEqual(copy({ ...ready, speaking: true }), ['speaking', 'Speaking', 'Saying the answer aloud.'])
  assert.equal(describePresence({ ...ready, speaking: false }).phase, 'idle')
})

test('a running turn outranks speaking', () => {
  const waiting = turn(call('a', 'write_file', { path: 'notes.md' }), request('a', 'write_file'))
  const running = turn(call('a', 'web_search', { query: 'weather in Lagos' }))
  assert.equal(describePresence({ ...ready, busy: true, speaking: true, turn: waiting }).phase, 'waiting')
  assert.equal(describePresence({ ...ready, busy: true, speaking: true, turn: running }).phase, 'working')
  assert.equal(describePresence({ ...ready, busy: true, speaking: true, turn: turn() }).phase, 'thinking')
})

test('speaking outranks listening and transcribing', () => {
  assert.equal(describePresence({ ...ready, speaking: true, voice: 'recording' }).phase, 'speaking')
  assert.equal(describePresence({ ...ready, speaking: true, voice: 'transcribing' }).phase, 'speaking')
})

test('a lost connection outranks speaking', () => {
  assert.equal(describePresence({ ...ready, connection: 'closed', speaking: true }).phase, 'offline')
})

test('speaking shows even when the model has gone away meanwhile', () => {
  assert.equal(describePresence({ ...ready, modelReady: false, speaking: true }).phase, 'speaking')
})
