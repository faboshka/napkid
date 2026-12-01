// What is read from GitHub, in the one form the rest of the migrator works with (spec 21.3). Nothing
// here is mapped to napkid yet: names, times, and text are as GitHub gave them.

export interface ExtractedOption {
  readonly id: string
  readonly name: string
  /** GitHub's name of the color, such as `GREEN`. */
  readonly color: string
}

export interface ExtractedField {
  readonly id: string
  readonly name: string
  /** GitHub's type of the field, such as `SINGLE_SELECT` or `DATE`. New types appear over time. */
  readonly dataType: string
  /** The options of a single-select field; null for every other field. */
  readonly options: readonly ExtractedOption[] | null
}

/** The value of a field that can be mapped. Values of other kinds, and empty ones, are not kept (spec 10.4). */
export type ExtractedFieldValue =
  | { readonly kind: "single-select"; readonly fieldId: string; readonly optionId: string }
  | { readonly kind: "date"; readonly fieldId: string; readonly date: string }

export interface ExtractedComment {
  readonly id: string
  readonly body: string
  readonly createdAt: string
  /** When the text was last edited; null when it never was. */
  readonly lastEditedAt: string | null
  /** The login of the author; null when GitHub no longer knows one. */
  readonly author: string | null
  readonly url: string
}

/** Where an item comes from, enough to find it again (spec 15.2). */
export type GitHubSource =
  | {
      readonly kind: "issue"
      readonly repository: string
      readonly number: number
      readonly nodeId: string
      readonly url: string
      readonly author: string | null
    }
  | { readonly kind: "draft"; readonly draftIssueId: string; readonly author: string | null }

export interface ExtractedItem {
  readonly projectItemId: string
  readonly archived: boolean
  readonly title: string
  readonly body: string
  readonly createdAt: string
  readonly updatedAt: string
  readonly labels: readonly string[]
  readonly comments: readonly ExtractedComment[]
  readonly fieldValues: readonly ExtractedFieldValue[]
  readonly source: GitHubSource
}

/** An item of the project that is not migrated, with the reason, for the report (spec 9.3, 9.4). */
export interface SkippedItem {
  readonly projectItemId: string
  readonly archived: boolean
  readonly reason: "pull-request" | "inaccessible" | "unsupported"
  /** For a pull request its address; otherwise what GitHub said, or the kind that is not supported. */
  readonly detail: string
}

export interface ExtractedProject {
  readonly id: string
  readonly number: number
  readonly title: string
  readonly url: string
  readonly owner: { readonly type: "user" | "organization"; readonly login: string }
  readonly fields: readonly ExtractedField[]
  readonly items: readonly ExtractedItem[]
  readonly skipped: readonly SkippedItem[]
  /** What reading the project asked of the API. The cost is null when GitHub did not say. */
  readonly usage: { readonly requests: number; readonly cost: number | null; readonly remaining: number | null }
}
