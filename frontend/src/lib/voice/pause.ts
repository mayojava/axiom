// Hears when you have stopped talking, from the microphone's level readings alone.
// No React and no DOM in here, so it can be tested with plain Node (see frontend/tests).

/** The settings, in one place. Times are in milliseconds; levels are on the 0 to 1 scale of core/level.ts. */
export const PAUSE = {
  quietMs: 2000, // quiet after your voice before the countdown starts
  countdownMs: 2000, // how long the countdown runs before the recording is sent
  holdMs: 150, // a sound must last this long to count as your voice
  margin: 0.14, // a sound is this far above the room's level…
  floor: 0.22, // …and never below this
  windowMs: 3000, // the room's level is judged over this much of the recent past…
  share: 0.1, // …as the reading this far up from the quietest, so one stray reading does not pass for the room
  settleMs: 150, // the first readings after the microphone opens are left out
  gapMs: 500, // readings further apart than this are not one steady stream
}

type Reading = { at: number; level: number }

/** What the detector remembers between readings. */
export type PauseState = {
  heard: boolean // a voice has been heard in this recording
  started: number | null // when the present stream of readings began; null while there is none
  latest: number // when the stream's latest reading was taken
  recent: readonly Reading[] // the stream's readings of the last windowMs, which the room is judged from
  soundSince: number | null // when the present run of sounds began
  quietSince: number // when the quiet began: the latest sound, or else the start of the stream
}

/** What every recording starts with. */
export const NOTHING_HEARD: PauseState = { heard: false, started: null, latest: 0, recent: [], soundSince: null, quietSince: 0 }

/** The room's own level: a little above the quietest of the recent readings. */
function roomLevel(readings: readonly Reading[]): number {
  const levels = readings.map((reading) => reading.level).sort((a, b) => a - b)
  return levels[Math.floor(PAUSE.share * (levels.length - 1))]
}

/**
 * Takes one reading: how loud the microphone was (0 to 1) at time `at`, in milliseconds on any
 * clock that only goes forward, and whether the page was visible. Returns what is remembered next.
 */
export function hear(state: PauseState, loudness: number, at: number, visible = true): PauseState {
  // Out of sight, nothing is counted and the stream of readings is broken. Only "heard" is kept.
  if (!visible) return { ...NOTHING_HEARD, heard: state.heard }

  // The first reading, the first one back in view, or the first after a stall starts a new
  // stream. It is not judged; the quiet is measured from it and the room is learnt afresh.
  if (state.started === null || at - state.latest > PAUSE.gapMs) {
    return { ...NOTHING_HEARD, heard: state.heard, started: at, latest: at, quietSince: at }
  }

  // A microphone that has just opened is not judged, and does not count toward the room.
  if (at - state.started < PAUSE.settleMs) return { ...state, latest: at }

  const recent = [...state.recent.filter((reading) => at - reading.at <= PAUSE.windowMs), { at, level: loudness }]
  const sound = loudness > Math.max(PAUSE.floor, roomLevel(recent) + PAUSE.margin)
  // Any sound ends the quiet. Only sounds that keep coming for holdMs are a voice, and that is
  // judged as it happens, never looking back: a noise that was already on is not a voice.
  const soundSince = sound ? (state.soundSince ?? at) : null
  return {
    heard: state.heard || (soundSince !== null && at - soundSince >= PAUSE.holdMs),
    started: state.started,
    latest: at,
    recent,
    soundSince,
    quietSince: sound ? at : state.quietSince,
  }
}

/**
 * The whole seconds left before the recording should send itself: null while nothing is
 * counting down, then 2 and 1 to show, then 0, which means send now.
 */
export function secondsLeft(state: PauseState): number | null {
  if (!state.heard) return null
  const quiet = state.latest - state.quietSince // no time at all while there is no stream of readings
  if (quiet < PAUSE.quietMs) return null
  return Math.max(0, Math.ceil((PAUSE.quietMs + PAUSE.countdownMs - quiet) / 1000))
}
