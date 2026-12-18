// Says sentences one after another. No React and no DOM in here, so it can be tested with
// plain Node (see frontend/tests). The player does the fetching and the playing.
//
// Each sentence is fetched while the one before it plays, so there is no gap between them and
// never more than one request ahead. Aborting the signal stops it.

export type Player<T> = {
  /** Gets one sentence ready to play. Rejects when it can't be spoken. */
  fetch(text: string, signal: AbortSignal): Promise<T>
  /** Plays it. Resolves when it has ended, or as soon as the signal aborts. */
  play(clip: T, signal: AbortSignal): Promise<void>
}

/**
 * Plays the texts in order. Resolves 'finished' when the last has ended and 'stopped' when the
 * signal aborted first. Rejects with the player's error when one can't be fetched or played;
 * nothing after it is played.
 */
export async function sayInOrder<T>(texts: readonly string[], player: Player<T>, signal: AbortSignal): Promise<'finished' | 'stopped'> {
  const fetchAhead = (text: string) => {
    const fetched = player.fetch(text, signal)
    fetched.catch(() => {}) // it is awaited when its turn comes; until then a failure is not "unhandled"
    return fetched
  }

  if (signal.aborted) return 'stopped'
  // Stopping is noticed at once, whether or not the fetch that is on its way listens to the signal.
  const stopped = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('stopped')), { once: true })
  })
  stopped.catch(() => {})
  let next = texts.length > 0 ? fetchAhead(texts[0]) : undefined
  for (let index = 0; next; index++) {
    try {
      const clip = await Promise.race([next, stopped])
      if (signal.aborted) return 'stopped'
      const playing = player.play(clip, signal) // sound first, then the request for what comes after it
      next = index + 1 < texts.length ? fetchAhead(texts[index + 1]) : undefined
      await playing
    } catch (error) {
      if (signal.aborted) return 'stopped' // a fetch or a clip cut short by stopping is not a failure
      throw error
    }
    if (signal.aborted) return 'stopped'
  }
  return 'finished'
}
