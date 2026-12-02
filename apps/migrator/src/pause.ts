/**
 * Waits, and stops waiting as soon as the run is ended. A wait that GitHub asks for can be minutes
 * long (migrator spec 8.5), and a run that the user ended must not sit it out (spec 22.4).
 */
export function pause(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    const over = (): void => {
      clearTimeout(timer)
      signal.removeEventListener("abort", over)
      resolve()
    }
    const timer = setTimeout(over, milliseconds)
    signal.addEventListener("abort", over, { once: true })
  })
}
