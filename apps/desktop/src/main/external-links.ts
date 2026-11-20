import { type ExternalLinkResult, err, type IpcResult, ok } from "@napkid/contracts"

export interface ExternalLinkDependencies {
  /** Shows a message with buttons and answers with the position of the one that was chosen. */
  readonly ask: (question: {
    readonly message: string
    readonly detail: string
    readonly buttons: readonly string[]
    /** The button that Escape and closing the message stand for. */
    readonly cancel: number
  }) => Promise<number>
  /** Hands an address to the system's default browser. */
  readonly open: (url: string) => Promise<void>
  readonly copy: (text: string) => void
}

const OPEN = ["Open Link", "Copy Link", "Cancel"] as const
const REFUSED = ["Copy Link", "Close"] as const

/**
 * Why a link is not opened, or `null` when it may be, after the user has agreed (spec 14.6). Only
 * `https` opens. An address with a user name in front of the host is refused as well: it is the usual
 * way to make one site look like another, and nothing in a Markdown note needs it.
 */
export function refusalFor(url: URL | null): string | null {
  if (url === null) {
    return "This is not a complete web address."
  }
  if (url.protocol !== "https:") {
    return `napkid opens only https links. This one starts with "${url.protocol}".`
  }
  if (url.username !== "" || url.password !== "") {
    return "napkid does not open links that carry a user name or a password."
  }
  return null
}

/**
 * The whole path of a link from a click to the browser (spec 14.6): the address is validated, the
 * user sees all of it and decides, and only then is it handed to the system. It runs in the main
 * process, so no page can skip the question. The window itself never navigates.
 */
export async function openExternalLink(
  raw: string,
  dependencies: ExternalLinkDependencies,
): Promise<IpcResult<ExternalLinkResult>> {
  const url = URL.parse(raw)
  const refusal = refusalFor(url)
  if (refusal !== null) {
    const choice = await dependencies.ask({
      message: "This link was not opened",
      detail: `${refusal}\n\n${url?.href ?? raw}`,
      buttons: REFUSED,
      cancel: REFUSED.indexOf("Close"),
    })
    if (REFUSED[choice] === "Copy Link") {
      dependencies.copy(url?.href ?? raw)
      return ok({ outcome: "copied" })
    }
    return ok({ outcome: "refused" })
  }
  // What is shown is what is opened: the address as the browser will read it.
  const address = (url as URL).href
  const choice = await dependencies.ask({
    message: "Open this link in your browser?",
    detail: address,
    buttons: OPEN,
    cancel: OPEN.indexOf("Cancel"),
  })
  if (OPEN[choice] === "Copy Link") {
    dependencies.copy(address)
    return ok({ outcome: "copied" })
  }
  if (OPEN[choice] !== "Open Link") {
    return ok({ outcome: "cancelled" })
  }
  try {
    await dependencies.open(address)
  } catch {
    return err("INTERNAL_ERROR", "The system could not open the link.")
  }
  return ok({ outcome: "opened" })
}
