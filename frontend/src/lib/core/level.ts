// Turning microphone samples into a 0..1 level the core can move to.

const FLOOR = -52 // dBFS; at or below this is silence
const CEILING = -12 // dBFS; at or above this is as loud as it gets

/** How loud a block of samples (-1..1) is, from 0 (silence) to 1. Speech at a laptop microphone lands around 0.5 to 0.8. */
export function loudness(samples: ArrayLike<number>): number {
  let sum = 0
  let count = 0
  for (let index = 0; index < samples.length; index++) {
    const sample = samples[index]
    if (!Number.isFinite(sample)) continue
    sum += sample * sample
    count++
  }
  if (count === 0 || sum === 0) return 0
  const decibels = 10 * Math.log10(sum / count)
  return Math.max(0, Math.min(1, (decibels - FLOOR) / (CEILING - FLOOR)))
}

const RISE = 0.055 // seconds; quick enough to catch the start of a word
const FALL = 0.25 // seconds; slow enough not to flicker between syllables

/** Ease the level being shown toward a new reading, `dt` seconds after the last one. */
export function follow(previous: number, next: number, dt: number): number {
  if (!(dt > 0)) return previous
  const constant = next > previous ? RISE : FALL
  return previous + (next - previous) * (1 - Math.exp(-dt / constant))
}
