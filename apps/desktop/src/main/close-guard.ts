export interface CloseGuardOptions {
  /** Asks the window what to do about its unsaved content. */
  readonly requestClose: () => void
  /** Closes the window; the guard lets this close through. */
  readonly closeWindow: () => void
}

export interface CloseGuard {
  /**
   * Called when the window is about to close. `true` means the close has to wait: the window has been
   * asked, or is still being asked.
   */
  intercept(): boolean
  /** The window says whether it has unsaved content and is listening for a close request. */
  arm(armed: boolean): void
  /** The window's answer to a close request. */
  answer(proceed: boolean): void
  /** The page loaded anew, went away, or stopped responding: nobody is there to ask. */
  reset(): void
}

/**
 * Holds a closing window back while it has unsaved content (spec 12.9), without ever trapping the user:
 * the guard is on only while the page says so, a page that reloads or dies switches it off, and a
 * second close request while one is being answered changes nothing.
 */
export function createCloseGuard(options: CloseGuardOptions): CloseGuard {
  let armed = false
  let asking = false
  let confirmed = false
  return {
    intercept() {
      if (confirmed || !armed) {
        return false
      }
      if (!asking) {
        asking = true
        options.requestClose()
      }
      return true
    },
    arm(value) {
      armed = value
    },
    answer(proceed) {
      if (!asking) {
        return
      }
      asking = false
      if (proceed) {
        confirmed = true
        options.closeWindow()
      }
    },
    reset() {
      armed = false
      asking = false
      confirmed = false
    },
  }
}
