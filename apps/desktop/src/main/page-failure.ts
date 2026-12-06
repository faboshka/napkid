import type { PageFailureReport } from "@napkid/contracts"

/**
 * The entry of the log for a page that failed while it was drawn (spec 12.15): the kind of error, where
 * it was thrown, and the components around it. The report has been checked against its schema before
 * it gets here, so every line of it is a line of a stack and nothing else.
 */
export function pageFailureEntry(report: PageFailureReport): string {
  const part = (title: string, lines: readonly string[]): string[] =>
    lines.length === 0 ? [`${title}: not known`] : [`${title}:`, ...lines.map((line) => `  ${line}`)]
  return [
    `The page failed while it was drawn: ${report.name}`,
    ...part("thrown", report.stack),
    ...part("components", report.components),
  ].join("\n")
}
