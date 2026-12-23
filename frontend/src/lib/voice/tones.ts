// The cues of voice: a rising tone just before the microphone opens again, a falling tone when
// a conversation ends by itself, and one soft note, "heard", when a recording you made has ended
// and is on its way to be answered aloud. The page makes them with the
// browser's oscillators, so there are no sound files. They are short and quiet.
// No React in here; the browser's audio is handed in (see frontend/tests/tones.test.ts).

export type Tone = 'rising' | 'falling' | 'heard'

export const TONE = {
  noteMs: 80, // how long a note is: the rising and the falling tone are two of them, heard is one
  gain: 0.05, // of full volume: a cue, not an alarm
  edgeMs: 10, // a note fades in and out over this long, so that it does not click
  graceMs: 100, // how long after its end a tone is given up on, if the browser does not report the end
}

/** The notes of a tone: the pitch of each, when it starts and how long it lasts. */
export function toneNotes(kind: Tone): { hz: number; atMs: number; ms: number }[] {
  if (kind === 'heard') return [{ hz: 587, atMs: 0, ms: TONE.noteMs }] // D5, the note both others begin with
  const [first, second] = kind === 'rising' ? [587, 880] : [587, 392] // D5 up to A5, or down to G4
  return [
    { hz: first, atMs: 0, ms: TONE.noteMs },
    { hz: second, atMs: TONE.noteMs, ms: TONE.noteMs },
  ]
}

/** How long a tone lasts. */
export function toneMs(kind: Tone): number {
  return Math.max(...toneNotes(kind).map((note) => note.atMs + note.ms))
}

/**
 * Plays a tone on the context, straight to the loudspeaker. Resolves when it is over.
 * It never rejects: a tone that cannot be played is skipped.
 */
export function playTone(context: AudioContext, kind: Tone): Promise<void> {
  return new Promise<void>((resolve) => {
    const notes = toneNotes(kind)
    let playing = notes.length
    let over = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const finish = () => {
      if (over) return
      over = true
      clearTimeout(timer)
      resolve()
    }
    try {
      const began = context.currentTime
      const edge = TONE.edgeMs / 1000
      for (const note of notes) {
        const from = began + note.atMs / 1000
        const to = from + note.ms / 1000
        const oscillator = context.createOscillator()
        const volume = context.createGain()
        oscillator.type = 'sine'
        oscillator.frequency.value = note.hz
        volume.gain.setValueAtTime(0, from)
        volume.gain.linearRampToValueAtTime(TONE.gain, from + edge)
        volume.gain.setValueAtTime(TONE.gain, to - edge)
        volume.gain.linearRampToValueAtTime(0, to)
        oscillator.connect(volume)
        volume.connect(context.destination)
        oscillator.onended = () => {
          try {
            volume.disconnect()
          } catch {
            // already gone
          }
          if (--playing === 0) finish()
        }
        oscillator.start(from)
        oscillator.stop(to)
      }
      // The end is the browser's to report. If it never does, the clock decides.
      timer = setTimeout(finish, toneMs(kind) + TONE.graceMs)
    } catch {
      finish()
    }
  })
}
