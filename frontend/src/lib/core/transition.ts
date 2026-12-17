// Moves the core between its places with the browser's View Transitions, where it has them.

/** How long, in ms, the browser gets to run the update before it is run without it. */
export const PATIENCE = 400

/** The one method of `document` this needs, so it can be tested without a browser. */
export type TransitionDocument = { startViewTransition?: (update: () => void) => unknown }

/**
 * When the browser skips a transition (a hidden tab, two elements with one name) the transition's
 * `ready` promise rejects. That is not worth an error in the console, so it is handled here.
 * `updateCallbackDone` is left alone on purpose: it is how a failing update still gets reported.
 */
function quiet(transition: unknown) {
  const ready = (transition as { ready?: { catch?: (handler: () => void) => unknown } } | null | undefined)?.ready
  if (typeof ready?.catch === 'function') ready.catch(() => {})
}

/**
 * Runs `update` exactly once: inside a view transition when the browser has them and motion is
 * allowed, otherwise straight away. A browser calls `update` a moment after this returns (and if
 * it has not within PATIENCE, the update runs anyway), so the caller must not rely on it having
 * run yet.
 */
export function moveWith(doc: TransitionDocument, still: boolean, update: () => void): void {
  let ran = false
  let failed: { error: unknown } | undefined
  const once = () => {
    if (ran) return
    ran = true
    try {
      update()
    } catch (error) {
      failed = { error }
      throw error
    }
  }

  if (!still && typeof doc.startViewTransition === 'function') {
    try {
      quiet(doc.startViewTransition(once))
      // The browser runs the update on its next frame. A window that is not drawing frames would
      // hold it back for as long as it stays that way, so the wait has a limit.
      setTimeout(once, PATIENCE)
      return
    } catch (error) {
      if (failed) throw error // the update itself broke: that is the caller's to hear about
      // Otherwise the browser would not start a transition. Carry on without one.
    }
  }
  once()
}
