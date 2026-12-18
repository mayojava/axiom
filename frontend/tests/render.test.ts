import assert from 'node:assert/strict'
import { test } from 'node:test'
import { coreDetail } from '../src/lib/core/detail'
import type { CorePhase } from '../src/lib/core/presence'
import { CORE_COLOURS, drawCore } from '../src/lib/core/render'
import type { CoreContext, CoreFrame } from '../src/lib/core/render'
import { PING_LIFE } from '../src/lib/core/signal'

type Call = { name: string; args: number[] }
type Path = { points: [number, number][]; closed: boolean }

/** A stand-in for a canvas context that writes down everything it is asked to draw. */
function recorder() {
  const calls: Call[] = []
  const styles: string[] = []
  const widths: number[] = []
  const paths: Path[] = []
  const log = (name: string) => (...args: number[]) => {
    calls.push({ name, args })
    if (name === 'beginPath') paths.push({ points: [], closed: false })
    if (name === 'moveTo' || name === 'lineTo') paths.at(-1)?.points.push([args[0], args[1]])
    if (name === 'closePath' && paths.length) paths[paths.length - 1].closed = true
  }
  const gradient = {
    addColorStop: (offset: number, colour: string) => {
      calls.push({ name: 'addColorStop', args: [offset] })
      styles.push(colour)
    },
  }
  const context = {
    clearRect: log('clearRect'),
    fillRect: log('fillRect'),
    beginPath: log('beginPath'),
    closePath: log('closePath'),
    arc: log('arc'),
    ellipse: log('ellipse'),
    moveTo: log('moveTo'),
    lineTo: log('lineTo'),
    stroke: log('stroke'),
    fill: log('fill'),
    createRadialGradient: (...args: number[]) => {
      calls.push({ name: 'createRadialGradient', args })
      return gradient
    },
    set fillStyle(value: unknown) {
      if (typeof value === 'string') styles.push(value)
    },
    set strokeStyle(value: unknown) {
      if (typeof value === 'string') styles.push(value)
    },
    set lineWidth(value: number) {
      widths.push(value)
    },
  }
  return { context: context as unknown as CoreContext, calls, styles, widths, paths }
}

const frame = (changes: Partial<CoreFrame> = {}): CoreFrame => ({
  time: 3.7,
  spin: 1.1,
  phase: 'idle',
  energy: 0.12,
  level: 0,
  lookX: 0,
  lookY: 0,
  pings: [],
  ...changes,
})

const draw = (size: number, changes: Partial<CoreFrame> = {}) => {
  const recording = recorder()
  drawCore(recording.context, size, frame(changes))
  return recording
}

const PHASES: CorePhase[] = ['idle', 'listening', 'speaking', 'thinking', 'working', 'waiting', 'offline']
const count = (calls: Call[], name: string) => calls.filter((call) => call.name === name).length
/** Rings centred on the canvas and wider than the sphere: only pings draw those. */
const rings = (calls: Call[], size: number) =>
  calls
    .filter((call) => call.name === 'arc' && call.args[0] === size / 2 && call.args[1] === size / 2 && call.args[2] > coreDetail(size).radius * 1.01)
    .map((call) => call.args[2])
const reach = (path: Path, size: number) => Math.max(...path.points.map(([x, y]) => Math.hypot(x - size / 2, y - size / 2)))

// ---------- it is safe ----------

test('draws nothing when it has no size', () => {
  for (const size of [0, -5, Number.NaN]) assert.equal(draw(size).calls.length, 0)
})

test('passes only finite numbers to the canvas', () => {
  for (const size of [32, 38, 72, 300]) {
    for (const phase of PHASES) {
      for (const energy of [0, 1]) {
        for (const level of [0, 1]) {
          const { calls, widths } = draw(size, { phase, energy, level, lookX: 1, lookY: -1, pings: [0, 0.4, 1.2] })
          const broken = calls.find((call) => call.args.some((value) => typeof value === 'number' && !Number.isFinite(value)))
          assert.equal(broken, undefined, `${phase} at ${size}px passed ${JSON.stringify(broken)}`)
          assert.ok(widths.every(Number.isFinite))
        }
      }
    }
  }
})

test('survives a frame full of nonsense', () => {
  const { calls } = draw(300, { time: Number.NaN, spin: Number.NaN, energy: Number.NaN, level: Number.POSITIVE_INFINITY, lookX: Number.NaN, lookY: Number.NaN, pings: [Number.NaN, -3] })
  assert.ok(calls.length > 0)
  assert.equal(calls.find((call) => call.args.some((value) => typeof value === 'number' && !Number.isFinite(value))), undefined)
})

test('stays inside its square', () => {
  for (const size of [32, 38, 56, 72, 132, 300, 320]) {
    for (const phase of ['listening', 'speaking', 'working'] as const) {
      for (const look of [-1, 1]) {
        const { calls } = draw(size, { phase, energy: 1, level: 1, lookX: look, lookY: look, pings: [0, 0.3, 0.9, PING_LIFE - 0.01] })
        const inside = (value: number) => value >= -1 && value <= size + 1
        for (const call of calls) {
          const [x, y, radius = 0] = call.args
          if (call.name === 'moveTo' || call.name === 'lineTo') assert.ok(inside(x) && inside(y), `${call.name}(${x}, ${y}) at ${size}px`)
          if (call.name === 'arc') assert.ok(inside(x - radius) && inside(x + radius) && inside(y - radius) && inside(y + radius), `arc(${x}, ${y}, ${radius}) at ${size}px`)
          if (call.name === 'ellipse') assert.ok(Math.max(call.args[2], call.args[3]) <= size / 2 + 1, `ellipse radii at ${size}px`)
        }
      }
    }
  }
})

test('is the same picture for the same frame', () => {
  const first = draw(300, { phase: 'working', energy: 0.8, pings: [0.5] })
  const second = draw(300, { phase: 'working', energy: 0.8, pings: [0.5] })
  assert.deepEqual(first.calls, second.calls)
  assert.deepEqual(first.styles, second.styles)
})

// ---------- detail follows size ----------

test('draws far fewer line segments when small', () => {
  assert.ok(count(draw(38).calls, 'lineTo') < count(draw(300).calls, 'lineTo') / 4)
})

test('the small core is a bare globe: no dots, no orbit', () => {
  const small = draw(38).calls
  assert.equal(count(small, 'ellipse'), 0)
  assert.ok(count(small, 'arc') <= 3, `${count(small, 'arc')} arcs at 38px`)
})

test('the large core has its dots and its orbit', () => {
  const large = draw(300).calls
  assert.ok(count(large, 'arc') > 900)
  assert.ok(count(large, 'ellipse') >= 2)
})

test('never strokes thinner than 0.6px', () => {
  for (let size = 16; size <= 400; size += 8) {
    const { widths } = draw(size, { phase: 'listening', level: 1, energy: 1, pings: [0.1, 1.3] })
    assert.ok(Math.min(...widths) >= 0.6, `a ${Math.min(...widths)}px stroke at ${size}px`)
  }
})

// ---------- it shows its state ----------

test('is amber while waiting and grey-green when offline', () => {
  const waiting = draw(72, { phase: 'waiting' }).styles
  assert.ok(waiting.some((style) => style.includes(CORE_COLOURS.waiting)))
  assert.ok(!waiting.some((style) => style.includes(CORE_COLOURS.idle)))
  assert.ok(draw(72, { phase: 'offline' }).styles.some((style) => style.includes(CORE_COLOURS.offline)))
})

test('has a colour for every phase', () => {
  for (const phase of PHASES) assert.match(CORE_COLOURS[phase], /^\d{1,3},\d{1,3},\d{1,3}$/)
})

test('turning the pointer turns the globe', () => {
  assert.notDeepEqual(draw(300, { lookX: 1 }).calls, draw(300, { lookX: 0 }).calls)
})

test('spin turns the globe', () => {
  assert.notDeepEqual(draw(300, { spin: 2 }).calls, draw(300, { spin: 1.1 }).calls)
})

test('a livelier core is drawn differently from a calm one', () => {
  assert.notDeepEqual(draw(300, { energy: 1 }).calls, draw(300, { energy: 0 }).calls)
})

// ---------- pings ----------

test('a ping draws a ring outside the sphere', () => {
  assert.equal(rings(draw(300).calls, 300).length, 0)
  assert.equal(rings(draw(300, { pings: [0.5] }).calls, 300).length, 1)
})

test('a ping ring grows with its age', () => {
  const [young] = rings(draw(300, { pings: [0.2] }).calls, 300)
  const [old] = rings(draw(300, { pings: [1.0] }).calls, 300)
  assert.ok(old > young)
})

test('a ping is gone once its life is over, and one from the future never shows', () => {
  assert.equal(rings(draw(300, { pings: [PING_LIFE, PING_LIFE + 3, -0.5] }).calls, 300).length, 0)
})

// ---------- listening ----------

test('draws an aura while listening', () => {
  assert.equal(draw(300, { phase: 'listening' }).paths.filter((path) => path.closed).length, 1)
})

test('a louder voice reaches further while listening', () => {
  for (const size of [72, 300]) {
    const quiet = draw(size, { phase: 'listening', level: 0 }).paths.find((path) => path.closed)!
    const loud = draw(size, { phase: 'listening', level: 1 }).paths.find((path) => path.closed)!
    assert.ok(reach(loud, size) > reach(quiet, size) * 1.05, `the aura did not grow at ${size}px`)
  }
})

test('draws no aura unless it is listening or speaking', () => {
  for (const phase of PHASES.filter((phase) => phase !== 'listening' && phase !== 'speaking')) {
    assert.equal(draw(300, { phase, level: 1 }).paths.filter((path) => path.closed).length, 0, phase)
  }
})

// ---------- speaking ----------

test('draws an aura while speaking', () => {
  assert.equal(draw(300, { phase: 'speaking' }).paths.filter((path) => path.closed).length, 1)
})

test('Axiom’s own voice reaches further the louder it is', () => {
  for (const size of [72, 300]) {
    const quiet = draw(size, { phase: 'speaking', level: 0 }).paths.find((path) => path.closed)!
    const loud = draw(size, { phase: 'speaking', level: 1 }).paths.find((path) => path.closed)!
    assert.ok(reach(loud, size) > reach(quiet, size) * 1.05, `the aura did not grow at ${size}px`)
  }
})

test('in the header, where the line has no room to swell, Axiom’s voice makes it brighter', () => {
  // The aura is the last thing drawn, so the last colour set is its own.
  const strength = (level: number) => Number(draw(38, { phase: 'speaking', level }).styles.at(-1)?.match(/,([\d.]+)\)$/)?.[1])
  assert.ok(strength(1) > strength(0) + 0.3, `${strength(0)} to ${strength(1)}`)
})

test('speaking is drawn in Axiom’s own colour, not the microphone’s', () => {
  const speaking = draw(72, { phase: 'speaking', level: 1 }).styles
  assert.ok(speaking.some((style) => style.includes(CORE_COLOURS.speaking)))
  assert.ok(!speaking.some((style) => style.includes(CORE_COLOURS.listening)))
  assert.equal(CORE_COLOURS.speaking, CORE_COLOURS.idle)
})
