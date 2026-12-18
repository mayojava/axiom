// What the core's drawing reads each frame, besides its phase: how loud the microphone is, how
// recently something happened, where the pointer is. Plain data and plain functions, so the
// recorder, the composer and the agent's events can all write to it without a re-render.
import type { CorePhase } from './presence'

export type CoreSignal = {
  level: number // microphone loudness, 0..1; 0 unless the user is recording
  impulse: number // 0..1; jumps when something happens and dies away
  lookX: number // pointer, -1 (left) .. 1 (right) of the core
  lookY: number // pointer, -1 (above) .. 1 (below)
  pings: number[] // when recent strikes happened, in seconds on the caller's clock
}

/** How long a ping's ring stays on screen, in seconds. */
export const PING_LIFE = 1.4

const HALF_LIFE = 0.4 // seconds for the impulse to halve
const MAX_PINGS = 4
const AT_REST = 1e-4

export function createSignal(): CoreSignal {
  return { level: 0, impulse: 0, lookX: 0, lookY: 0, pings: [] }
}

/** Something small happened, like a keystroke. */
export function kick(signal: CoreSignal, amount: number) {
  if (!(amount > 0)) return
  signal.impulse = Math.min(1, signal.impulse + amount)
}

/** Something worth a visible ring happened, like a tool starting. `now` is in seconds. */
export function strike(signal: CoreSignal, amount: number, now: number) {
  if (!(amount > 0)) return
  kick(signal, amount)
  signal.pings = [...signal.pings, now].slice(-MAX_PINGS)
}

/** Move time on by `dt` seconds: the impulse dies away and old pings are forgotten. */
export function settle(signal: CoreSignal, dt: number, now: number) {
  if (dt > 0) {
    signal.impulse *= 0.5 ** (dt / HALF_LIFE)
    if (signal.impulse < AT_REST) signal.impulse = 0
  }
  if (signal.pings.some((ping) => now - ping > PING_LIFE)) {
    signal.pings = signal.pings.filter((ping) => now - ping <= PING_LIFE)
  }
}

const unit = (value: number) => (Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0)

/** Where the pointer is relative to the core; (0, 0) is dead centre. */
export function look(signal: CoreSignal, x: number, y: number) {
  signal.lookX = unit(x)
  signal.lookY = unit(y)
}

const BASE: Record<CorePhase, number> = { idle: 0.12, listening: 0.2, speaking: 0.3, thinking: 0.45, working: 0.75, waiting: 0.2, offline: 0 }
const share = (value: number) => (Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0)

/** How lively the core should be, 0..1: a floor set by its phase, raised by impulses and by the voice. */
export function energyOf(phase: CorePhase, signal: Pick<CoreSignal, 'level' | 'impulse'>): number {
  if (phase === 'offline') return 0
  return Math.min(1, BASE[phase] + 0.5 * share(signal.impulse) + 0.7 * share(signal.level))
}

/** The one signal the app's core reads. There is only ever one core on screen. */
export const coreSignal = createSignal()
