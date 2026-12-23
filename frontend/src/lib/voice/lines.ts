// What Axiom says while it works on a message you spoke, so that it is not silent from your
// last word until its answer: a soft note when your recording ends, a short line if the answer
// is not ready, a line for each tool it starts, and a line now and then on a long wait.
// No React and no browser in here, so every rule is pinned by a test (see frontend/tests/lines.test.ts).
//
// advance() is the rules: what has happened and when, in; the line to say, out. createLines()
// runs them with a clock, a voice and a note. The lines are a fixed list, so the speaker can
// keep each one ready and say it at once (speaker.ts).
import { ACTIVITY } from '../core/presence'
import type { AgentEvent } from '../types'

export const LINES = {
  firstMs: 1500, // the first line comes this long after your recording ended, if nothing was said
  gapMs: 3000, // at least this long between the end of one line and the start of the next
  stillMs: 10000, // after this long with no line, Axiom says it is still working
  // A tool is announced this long after it starts. One that needs your approval is reported as
  // started and asks a moment later: the question must come first, not "Writing your file."
  settleMs: 200,
}

/** Said when the answer is not ready yet. They take turns. */
export const FIRST_LINES = ['One moment.', 'Let me look.', 'On it.', 'Give me a second.']
/** Said on a long wait. They take turns. */
export const STILL_LINES = ['Still working.', 'Bear with me.', 'This is taking a little longer.']

/** What Axiom says when it starts a tool: the sentence the screen shows for it. None for a tool it has no sentence for. */
export function toolLine(name: string): string | null {
  return Object.hasOwn(ACTIVITY, name) ? ACTIVITY[name] : null
}

/** Every line there is. */
export const ALL_LINES: readonly string[] = [...new Set([...FIRST_LINES, ...STILL_LINES, ...Object.values(ACTIVITY)])]

/** Where the wait for an answer stands. Times are milliseconds on one clock. */
export type Wait = {
  on: boolean // a spoken message is being worked on, to be answered aloud
  run: number // which wait this is, so that the end of an old line is not taken for the end of a new one
  since: number // when the recording ended
  quiet: number // since when Axiom has been quiet: the end of its last line, or of a question it asked
  voiced: boolean // Axiom has said something in this wait
  saying: boolean // a line is in the air
  named: readonly string[] // the tool sentences said in this wait: each is said once
  asking: readonly string[] // the approvals Axiom is waiting for
  tools: readonly { id: string; name: string; at: number; told: boolean }[] // the tools running now, in the order they started, and when
  first: number // whose turn it is among the first lines; kept from one wait to the next
  still: number // and among the still-working lines
}
export const NO_WAIT: Wait = { on: false, run: 0, since: 0, quiet: 0, voiced: false, saying: false, named: [], asking: [], tools: [], first: 0, still: 0 }

/** What the page tells the lines. */
export type LineNews =
  | { type: 'heard' } // a recording ended with something to send, and the answer will be said aloud
  | { type: 'tool'; id: string; name: string } // a tool started
  | { type: 'tool-over'; id: string } // and ended
  | { type: 'asking'; id: string } // Axiom asks to be allowed something; it says so itself
  | { type: 'allowed'; id: string } // and has its answer, yes or no
  | { type: 'over' } // the wait has ended: the answer is here, the turn failed, or voice was stopped

/** What an event of the running turn means for the lines. Nothing, for most. */
export function lineNews(event: AgentEvent): LineNews | null {
  switch (event.type) {
    case 'tool_call': return { type: 'tool', id: event.id, name: event.name }
    case 'tool_result': return { type: 'tool-over', id: event.id }
    case 'approval_request': return { type: 'asking', id: event.id }
    case 'approval_result': return { type: 'allowed', id: event.id }
    case 'answer':
    case 'error': return { type: 'over' }
    default: return null
  }
}

export type LineEvent = LineNews | { type: 'spoke' } | { type: 'tick' } // a line has ended; the clock has moved

export type Step = {
  wait: Wait
  say: string | null // the line to say now
  tone: boolean // play the "heard" note
  wakeAt: number | null // when a line could next come due, if nothing happens before
}

/**
 * The tool to announce: the latest one started that has a line and was not announced, and whose
 * sentence has not been said for this message. Ten searches are "Searching the web." once;
 * after that the still-working lines take over.
 */
function toAnnounce(wait: Wait): { id: string; line: string; at: number } | null {
  for (let index = wait.tools.length - 1; index >= 0; index--) {
    const { id, name, at, told } = wait.tools[index]
    const line = toolLine(name)
    if (!told && line && !wait.named.includes(line)) return { id, line, at }
  }
  return null
}

export function advance(before: Wait, event: LineEvent, at: number): Step {
  let wait = before
  let tone = false
  switch (event.type) {
    case 'heard':
      wait = { ...NO_WAIT, on: true, run: before.run + 1, since: at, quiet: at, first: before.first, still: before.still }
      tone = true
      break
    case 'over':
      return { wait: { ...NO_WAIT, run: before.run, first: before.first, still: before.still }, say: null, tone: false, wakeAt: null }
    case 'tool':
      if (wait.on && !wait.tools.some((running) => running.id === event.id)) wait = { ...wait, tools: [...wait.tools, { id: event.id, name: event.name, at, told: false }] }
      break
    case 'tool-over':
      wait = { ...wait, tools: wait.tools.filter((running) => running.id !== event.id) }
      break
    case 'asking':
      if (wait.on && !wait.asking.includes(event.id)) wait = { ...wait, asking: [...wait.asking, event.id] }
      break
    case 'allowed':
      // Axiom asked aloud, so what follows keeps its distance as it does after a line.
      if (wait.asking.includes(event.id)) wait = { ...wait, asking: wait.asking.filter((id) => id !== event.id), quiet: at, voiced: true }
      break
    case 'spoke':
      if (wait.saying) wait = { ...wait, saying: false, quiet: at, voiced: true }
      break
    case 'tick':
      break
  }
  if (!wait.on || wait.saying || wait.asking.length > 0) return { wait, say: null, tone, wakeAt: null }

  const tool = toAnnounce(wait)
  const toolAt = tool ? Math.max(wait.voiced ? wait.quiet + LINES.gapMs : wait.since, tool.at + LINES.settleMs) : Infinity
  const generalAt = wait.voiced ? wait.quiet + LINES.stillMs : wait.since + LINES.firstMs
  if (tool && toolAt <= at) {
    const tools = wait.tools.map((running) => (running.id === tool.id ? { ...running, told: true } : running))
    return { wait: { ...wait, tools, saying: true, named: [...wait.named, tool.line] }, say: tool.line, tone, wakeAt: null }
  }
  if (generalAt <= at) {
    const [list, turn] = wait.voiced ? [STILL_LINES, wait.still] : [FIRST_LINES, wait.first]
    const line = list[turn % list.length]
    const next = wait.voiced ? { still: wait.still + 1 } : { first: wait.first + 1 }
    return { wait: { ...wait, ...next, saying: true }, say: line, tone, wakeAt: null }
  }
  return { wait, say: null, tone, wakeAt: Math.min(toolAt, generalAt) }
}

/** What the runner needs from the page. */
export type LineParts = {
  /** Says a line. Settles when it has ended, was cut, or could not be said at all. */
  say(line: string): Promise<unknown>
  /** Plays the "heard" note. */
  tone(): void
  /** The time now, in milliseconds. */
  now(): number
  /** Runs it after that many milliseconds. Returns what calls it off. */
  later(run: () => void, ms: number): () => void
}

/** The rules, running: tell it what happens, and it says the lines when they come due. */
export function createLines(parts: LineParts): { tell(news: LineNews): void } {
  let wait = NO_WAIT
  let off: (() => void) | undefined // calls off the clock that is waiting for the next line

  const step = (event: LineEvent) => {
    const next = advance(wait, event, parts.now())
    wait = next.wait
    off?.()
    off = undefined
    if (next.tone) {
      try {
        parts.tone()
      } catch {
        // A note that cannot be played is skipped.
      }
    }
    if (next.say) {
      const run = wait.run
      // A line that cannot be said has ended too: the next one keeps its distance all the same.
      const ended = () => {
        if (wait.run === run) step({ type: 'spoke' })
      }
      let said: Promise<unknown>
      try {
        said = Promise.resolve(parts.say(next.say))
      } catch {
        said = Promise.resolve()
      }
      said.then(ended, ended)
    }
    if (next.wakeAt !== null) off = parts.later(() => step({ type: 'tick' }), Math.max(0, next.wakeAt - parts.now()))
  }

  return { tell: step }
}
