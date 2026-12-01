// What napkid asks of a name, an ID, and a color (migrator spec 12.1, 14.2, 16.4), and how something
// from GitHub is made to fit. Each function says whether it changed anything, for the report.

/** As napkid judges "one line": a line break or a control character (spec.md 6.2). */
function isBreakOrControl(code: number): boolean {
  return code < 0x20 || code === 0x7f || code === 0x85 || code === 0x2028 || code === 0x2029
}

/**
 * A text as one line of at most `max` characters, counted as napkid counts them: line breaks and
 * control characters become one space, the ends are trimmed, and what is too long is cut at the end.
 * Empty when nothing is left.
 */
export function oneLine(text: string, max: number): string {
  let line = ""
  let gap = false
  for (const character of text.toWellFormed()) {
    if (isBreakOrControl(character.codePointAt(0) ?? 0)) {
      gap = true
      continue
    }
    line += gap ? ` ${character}` : character
    gap = false
  }
  return [...line.trim()].slice(0, max).join("").trimEnd()
}

/** A name as it is compared with the usual names: without case, and without what stands around the words. */
export function plainName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[\s_-]+/g, " ")
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "")
}

const ID_MAX = 32

/**
 * IDs for the options of a status or priority field, in their order: made from the names, in the form
 * napkid accepts (spec.md 7.2). A name that yields nothing gets a numbered ID, and an ID that is
 * taken gets a number behind it.
 */
export function optionIds(names: readonly string[], kind: "status" | "priority"): string[] {
  const taken = new Set<string>()
  return names.map((name, index) => {
    const made = name
      .normalize("NFKD")
      // An accent is dropped, not turned into a hyphen: the letter under it stays in its word.
      .replace(/\p{M}+/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, ID_MAX)
      .replace(/-+$/, "")
    const base = made === "" ? `${kind}-${index + 1}` : made
    let id = base
    for (let number = 2; taken.has(id); number += 1) {
      const suffix = `-${number}`
      id = `${base.slice(0, ID_MAX - suffix.length).replace(/-+$/, "")}${suffix}`
    }
    taken.add(id)
    return id
  })
}

/**
 * GitHub's eight names for the color of an option, as the colors napkid stores. Where napkid has a
 * color of its own for the same hue, that one is used.
 */
const COLORS = {
  GRAY: "#8893A4",
  BLUE: "#5086D8",
  GREEN: "#399C75",
  YELLOW: "#D6A13C",
  ORANGE: "#D9824A",
  RED: "#D35D5D",
  PINK: "#D16BA5",
  PURPLE: "#8B78C8",
} as const

export const OPTION_COLORS: Readonly<Record<string, string>> = COLORS

/** The color for a name of GitHub's; gray, and `known` false, for a name the table does not have. */
export function optionColor(name: string): { color: string; known: boolean } {
  const color = OPTION_COLORS[name]
  return color === undefined ? { color: COLORS.GRAY, known: false } : { color, known: true }
}

const TAG_MAX = 50

/**
 * A label as a tag (spec 14.2): the smallest change that makes it one. Commas go, line breaks become
 * spaces, and what is longer than a tag may be is cut. Empty when nothing is left.
 */
export function tagOf(label: string): string {
  return oneLine(label.replaceAll(",", ""), TAG_MAX)
}
