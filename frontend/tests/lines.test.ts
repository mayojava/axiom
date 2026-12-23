import assert from 'node:assert/strict'
import { test } from 'node:test'
import { advance, ALL_LINES, createLines, FIRST_LINES, lineNews, LINES, NO_WAIT, STILL_LINES, toolLine, type Wait } from '../src/lib/voice/lines'

// What Axiom says while it works on a spoken message, and when. Times are milliseconds on a
// clock the tests hold, so every rule is checked without waiting.

type Step = [event: Parameters<typeof advance>[1], at: number]
const SEARCH = 'Searching the web.'
const READ = 'Reading the source.'
const heard: Step[0] = { type: 'heard' }
const tick: Step[0] = { type: 'tick' }
const spoke: Step[0] = { type: 'spoke' }
const over: Step[0] = { type: 'over' }
const tool = (id: string, name = 'web_search'): Step[0] => ({ type: 'tool', id, name })
const done = (id: string): Step[0] => ({ type: 'tool-over', id })

/** Runs what happens through the rules. Gives back what was said and when, and the last result. */
function run(steps: Step[], from: Wait = NO_WAIT) {
  let wait = from
  let last = { wait, say: null as string | null, tone: false, wakeAt: null as number | null }
  const said: [string, number][] = []
  for (const [event, at] of steps) {
    last = advance(wait, event, at)
    wait = last.wait
    if (last.say) said.push([last.say, at])
  }
  return { wait, said, last }
}

test('the end of a recording gets the heard note, and nothing is said yet', () => {
  const { said, last } = run([[heard, 1000]])
  assert.equal(last.tone, true)
  assert.deepEqual(said, [])
  assert.equal(last.wakeAt, 1000 + LINES.firstMs)
})

test('only the end of a recording gets the note', () => {
  const { last } = run([[heard, 0], [tick, 100]])
  assert.equal(last.tone, false)
})

test('a first line is said when nothing has been said for a moment', () => {
  assert.deepEqual(run([[heard, 1000], [tick, 1000 + LINES.firstMs - 1]]).said, [])
  assert.deepEqual(run([[heard, 1000], [tick, 1000 + LINES.firstMs]]).said, [[FIRST_LINES[0], 2500]])
})

test('while no spoken message is being worked on, nothing is said and nothing is waited for', () => {
  const { said, last } = run([[tool('a'), 0], [tick, 5000], [spoke, 6000], [tick, 60_000]])
  assert.deepEqual(said, [])
  assert.equal(last.wakeAt, null)
  assert.equal(last.tone, false)
})

test('a tool that starts before anything was said is announced a moment after it starts', () => {
  const started = run([[heard, 0], [tool('a'), 900]])
  assert.deepEqual(started.said, [])
  assert.equal(started.last.wakeAt, 900 + LINES.settleMs)
  assert.deepEqual(run([[heard, 0], [tool('a'), 900], [tick, 900 + LINES.settleMs]]).said, [[SEARCH, 1100]])
})

test('a tool that starts just as the first line is due does not hold the first line back', () => {
  const { said, last } = run([[heard, 0], [tool('a'), 1400], [tick, 1500]])
  assert.deepEqual(said, [[FIRST_LINES[0], 1500]])
  assert.equal(last.wakeAt, null)
})

test('a tool that first needs your approval is not announced before the question, only once it is allowed', () => {
  // The tool is reported as started, and the request to allow it follows at once.
  const steps: Step[] = [[heard, 0], [tool('a', 'write_file'), 900], [{ type: 'asking', id: 'a' }, 905], [tick, 1100], [tick, 5000]]
  assert.deepEqual(run(steps).said, [])
  assert.deepEqual(run([...steps, [{ type: 'allowed', id: 'a' }, 6000], [tick, 6000 + LINES.gapMs]]).said, [['Writing your file.', 9000]])
})

test('the events of a turn are told to the lines: tools, approvals, and the end', () => {
  assert.deepEqual(lineNews({ type: 'tool_call', id: 'a', name: 'web_search', args: {} }), { type: 'tool', id: 'a', name: 'web_search' })
  assert.deepEqual(lineNews({ type: 'tool_result', id: 'a', ok: true, preview: '', ms: 5 }), { type: 'tool-over', id: 'a' })
  assert.deepEqual(lineNews({ type: 'approval_request', id: 'a', name: 'write_file', args: {} }), { type: 'asking', id: 'a' })
  assert.deepEqual(lineNews({ type: 'approval_result', id: 'a', approved: false }), { type: 'allowed', id: 'a' })
  assert.deepEqual(lineNews({ type: 'answer', text: 'Done.' }), { type: 'over' })
  assert.deepEqual(lineNews({ type: 'error', message: 'No.' }), { type: 'over' })
  assert.equal(lineNews({ type: 'image', file: 'a.png' }), null)
  assert.equal(lineNews({ type: 'done', steps: 1, ms: 1, tokens: 1 }), null)
})

test('a tool Axiom has no sentence for is not announced, and the first line still comes', () => {
  const { said } = run([[heard, 0], [tool('a', 'something_new'), 900], [tick, LINES.firstMs]])
  assert.deepEqual(said, [[FIRST_LINES[0], LINES.firstMs]])
  assert.equal(toolLine('something_new'), null)
  assert.equal(toolLine('constructor'), null)
  assert.equal(toolLine('web_search'), SEARCH)
})

test('nothing is said while a line is in the air', () => {
  const { said, last } = run([[heard, 0], [tick, 1500], [tool('a'), 1600], [tick, 30_000]])
  assert.deepEqual(said, [[FIRST_LINES[0], 1500]])
  assert.equal(last.wakeAt, null) // the end of the line is what is waited for
})

test('a new line waits for a gap after the last one ended', () => {
  const start: Step[] = [[heard, 0], [tick, 1500], [spoke, 2500], [tool('a'), 3000]]
  const early = run(start)
  assert.deepEqual(early.said, [[FIRST_LINES[0], 1500]])
  assert.equal(early.last.wakeAt, 2500 + LINES.gapMs)
  assert.equal(run([...start, [tick, 2500 + LINES.gapMs - 1]]).said.length, 1)
  assert.deepEqual(run([...start, [tick, 2500 + LINES.gapMs]]).said[1], [SEARCH, 5500])
})

test('a tool that came and went inside the gap is not mentioned', () => {
  const { said, last } = run([[heard, 0], [tick, 1500], [spoke, 2500], [tool('a'), 3000], [done('a'), 4000], [tick, 5500]])
  assert.deepEqual(said, [[FIRST_LINES[0], 1500]])
  assert.equal(last.wakeAt, 2500 + LINES.stillMs)
})

test('three searches in a row are announced once', () => {
  const { said } = run([
    [heard, 0], [tool('a'), 1000], [tick, 1200], [spoke, 3000], [done('a'), 4000],
    [tool('b'), 4100], [tick, 6000], [done('b'), 7000],
    [tool('c'), 7100], [tick, 9000],
  ])
  assert.deepEqual(said, [[SEARCH, 1200]])
})

test('a tool sentence is said once for a message: after it, the still-working lines take over', () => {
  // Searches one after another for half a minute. Found by the review: the sentence came back after every still-working line.
  const { said } = run([
    [heard, 0], [tool('a'), 100], [tick, 300], [spoke, 1300], [done('a'), 2000],
    [tool('b'), 2100], [tick, 11_300], [spoke, 12_300], [done('b'), 13_000],
    [tool('c'), 13_100], [tick, 15_300], [tick, 22_300], [spoke, 23_300], [done('c'), 24_000],
    [tool('d'), 24_100], [tick, 26_300],
  ])
  assert.deepEqual(said, [[SEARCH, 300], [STILL_LINES[0], 11_300], [STILL_LINES[1], 22_300]])
})

test('searching and reading by turns are announced once each, not for the whole turn', () => {
  const { said } = run([
    [heard, 0], [tool('a'), 100], [tick, 300], [spoke, 1300], [done('a'), 1350],
    [tool('b', 'read_page'), 1400], [tick, 4300], [spoke, 5300], [done('b'), 5350],
    [tool('c'), 5400], [tick, 8300], [done('c'), 8350],
    [tool('d', 'read_page'), 8400], [tick, 11_300], [tick, 15_300],
  ])
  assert.deepEqual(said, [[SEARCH, 300], [READ, 4300], [STILL_LINES[0], 15_300]])
})

test('a tool that was announced is not announced again, however long it runs', () => {
  const { said } = run([[heard, 0], [tool('a'), 1000], [tick, 1200], [spoke, 3000], [tick, 13_000], [spoke, 14_000], [tick, 17_000], [tick, 20_000]])
  assert.deepEqual(said, [[SEARCH, 1200], [STILL_LINES[0], 13_000]])
})

test('a different tool is announced once the gap allows, the latest one started first', () => {
  const { said } = run([
    [heard, 0], [tool('a'), 1000], [tick, 1200], [spoke, 3000],
    [tool('b', 'read_page'), 3500], [tool('c', 'run_python'), 3600], [tick, 6000],
  ])
  assert.deepEqual(said, [[SEARCH, 1200], ['Running your code.', 6000]])
})

test('after a long quiet stretch Axiom says it is still working, with a different line each time', () => {
  const steps: Step[] = [[heard, 0], [tick, 1500], [spoke, 2500]]
  assert.equal(run([...steps, [tick, 2500 + LINES.stillMs - 1]]).said.length, 1)
  const { said } = run([...steps, [tick, 12_500], [spoke, 13_500], [tick, 23_500], [spoke, 24_500], [tick, 34_500], [spoke, 35_500], [tick, 45_500]])
  assert.deepEqual(said.slice(1), [[STILL_LINES[0], 12_500], [STILL_LINES[1], 23_500], [STILL_LINES[2], 34_500], [STILL_LINES[0], 45_500]])
})

test('a tool line is preferred to a still-working line that is due at the same moment', () => {
  const { said } = run([[heard, 0], [tick, 1500], [spoke, 2500], [{ type: 'asking', id: 'q' }, 2600], [tool('a'), 2700], [{ type: 'allowed', id: 'q' }, 2800], [tick, 30_000]])
  assert.deepEqual(said[1], [SEARCH, 30_000])
})

test('the first lines take turns from one spoken message to the next', () => {
  let wait = NO_WAIT
  const firsts: string[] = []
  for (let message = 0; message < FIRST_LINES.length + 1; message++) {
    const turn = run([[heard, 0], [tick, 1500], [spoke, 2500], [over, 3000]], wait)
    wait = turn.wait
    firsts.push(turn.said[0][0])
  }
  assert.deepEqual(firsts, [...FIRST_LINES, FIRST_LINES[0]])
})

test('no line is said while Axiom waits to be allowed something', () => {
  const { said, last } = run([[heard, 0], [{ type: 'asking', id: 'q' }, 1000], [tick, 1500], [tool('a'), 2000], [tick, 20_000]])
  assert.deepEqual(said, [])
  assert.equal(last.wakeAt, null)
})

test('once it is allowed, the lines go on after a gap, as after any speech', () => {
  const steps: Step[] = [[heard, 0], [{ type: 'asking', id: 'q' }, 1000], [tool('a'), 2000], [{ type: 'allowed', id: 'q' }, 8000]]
  const { said, last } = run(steps)
  assert.deepEqual(said, [])
  assert.equal(last.wakeAt, 8000 + LINES.gapMs)
  assert.deepEqual(run([...steps, [tick, 11_000]]).said, [[SEARCH, 11_000]])
  // With no tool to name, it is the still-working line, and only after the long stretch.
  const plain = run([[heard, 0], [{ type: 'asking', id: 'q' }, 1000], [{ type: 'allowed', id: 'q' }, 8000], [tick, 11_000]])
  assert.deepEqual(plain.said, [])
  assert.equal(plain.last.wakeAt, 8000 + LINES.stillMs)
})

test('when the wait is over nothing more is said, and the end of a line in the air starts nothing', () => {
  const { said, last, wait } = run([[heard, 0], [tick, 1500], [over, 1800], [spoke, 2500], [tool('a'), 2600], [tick, 60_000]])
  assert.deepEqual(said, [[FIRST_LINES[0], 1500]])
  assert.equal(last.wakeAt, null)
  assert.equal(wait.on, false)
})

test('a new spoken message starts afresh: the tools of the last one are forgotten', () => {
  const { said } = run([[heard, 0], [tool('a'), 100], [tick, 300], [spoke, 900], [over, 1000], [heard, 5000], [tick, 5100], [tick, 6500]])
  assert.deepEqual(said, [[SEARCH, 300], [FIRST_LINES[0], 6500]])
})

test('every line there is can be kept ready: no line is missing and none is listed twice', () => {
  for (const line of [...FIRST_LINES, ...STILL_LINES, SEARCH, READ, 'Transcribing your recording.']) assert.ok(ALL_LINES.includes(line), line)
  assert.equal(new Set(ALL_LINES).size, ALL_LINES.length)
  for (const line of ALL_LINES) assert.match(line, /^[A-Z].{3,40}\.$/) // short, and a sentence
})

// ---------- the runner: the rules with a clock, a voice and a note ----------

function clock() {
  const state = { now: 0, said: [] as string[], tones: 0, ends: [] as (() => void)[], timers: [] as { at: number; run: () => void; off: boolean }[] }
  const lines = createLines({
    say: (line) => {
      state.said.push(line)
      return new Promise<void>((resolve) => state.ends.push(resolve))
    },
    tone: () => void state.tones++,
    now: () => state.now,
    later: (run, ms) => {
      const timer = { at: state.now + ms, run, off: false }
      state.timers.push(timer)
      return () => void (timer.off = true)
    },
  })
  /** Moves the clock on, ringing every timer that comes due on the way. */
  const to = async (at: number) => {
    for (;;) {
      const next = state.timers.filter((timer) => !timer.off && timer.at <= at).sort((a, b) => a.at - b.at)[0]
      if (!next) break
      next.off = true
      state.now = Math.max(state.now, next.at)
      next.run()
    }
    state.now = at
    await new Promise((resolve) => setImmediate(resolve))
  }
  /** The line in the air ends. */
  const end = async (index = state.ends.length - 1) => {
    state.ends[index]()
    await new Promise((resolve) => setImmediate(resolve))
  }
  return { state, lines, to, end }
}

test('the runner plays the note, says each line when it comes due, and counts quiet from the end of the line', async () => {
  const { state, lines, to, end } = clock()
  lines.tell({ type: 'heard' })
  assert.equal(state.tones, 1)
  await to(1499)
  assert.deepEqual(state.said, [])
  await to(1500)
  assert.deepEqual(state.said, [FIRST_LINES[0]])
  await to(2600)
  await end()
  await to(2600 + LINES.stillMs - 1)
  assert.equal(state.said.length, 1)
  await to(2600 + LINES.stillMs)
  assert.deepEqual(state.said, [FIRST_LINES[0], STILL_LINES[0]])
})

test('the runner says a tool’s line a moment after the tool starts', async () => {
  const { state, lines, to } = clock()
  lines.tell({ type: 'heard' })
  await to(800)
  lines.tell({ type: 'tool', id: 'a', name: 'web_search' })
  assert.deepEqual(state.said, [])
  await to(800 + LINES.settleMs)
  assert.deepEqual(state.said, [SEARCH])
})

test('when the wait is over the runner’s clock is stopped', async () => {
  const { state, lines, to } = clock()
  lines.tell({ type: 'heard' })
  lines.tell({ type: 'over' })
  await to(60_000)
  assert.deepEqual(state.said, [])
  assert.equal(state.timers.filter((timer) => !timer.off).length, 0)
})

test('the end of a line from an earlier message does not count for the next one', async () => {
  const { state, lines, to, end } = clock()
  lines.tell({ type: 'heard' })
  await to(1500) // "One moment." is in the air
  lines.tell({ type: 'over' })
  await to(5000)
  lines.tell({ type: 'heard' })
  await to(6500) // the next message's first line
  assert.deepEqual(state.said, [FIRST_LINES[0], FIRST_LINES[1]])
  await end(0) // the old line ends only now
  await to(6500 + LINES.stillMs + 5000)
  assert.equal(state.said.length, 2) // the new line is still in the air: nothing was said over it
})

test('a voice or a note that breaks does not stop the runner', async () => {
  const said: string[] = []
  let now = 0
  const timers: (() => void)[] = []
  const lines = createLines({
    say: (line) => {
      said.push(line)
      return Promise.reject(new Error('no voice'))
    },
    tone: () => {
      throw new Error('no sound')
    },
    now: () => now,
    later: (run) => {
      timers.push(run)
      return () => {}
    },
  })
  lines.tell({ type: 'heard' })
  now = 1500
  timers.shift()?.()
  await new Promise((resolve) => setImmediate(resolve))
  now = 1500 + LINES.stillMs
  timers.at(-1)?.()
  assert.deepEqual(said, [FIRST_LINES[0], STILL_LINES[0]])
})
