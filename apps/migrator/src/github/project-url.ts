import { MigratorError } from "../errors.ts"

/** A GitHub Project V2, as its address names it (spec 6.4). */
export interface ProjectReference {
  readonly ownerType: "user" | "organization"
  readonly owner: string
  readonly number: number
}

const OWNER_SEGMENTS = { users: "user", orgs: "organization" } as const
// What GitHub accepts as a login: letters, digits, and single hyphens inside, 39 characters at most.
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/
const NUMBER = /^[1-9][0-9]{0,8}$/

const FORMS =
  "Give the address of a GitHub Project: https://github.com/users/NAME/projects/NUMBER or https://github.com/orgs/NAME/projects/NUMBER."

function refuse(reason: string): never {
  throw new MigratorError("PROJECT_URL_INVALID", `${reason} ${FORMS}`)
}

function isOwnerSegment(segment: string | undefined): segment is keyof typeof OWNER_SEGMENTS {
  return segment !== undefined && Object.hasOwn(OWNER_SEGMENTS, segment)
}

/**
 * Reads the address of a project. The address of one of its views is taken for the project. Nothing
 * but github.com over https is accepted, and nothing in the address is ever used as an API endpoint.
 */
export function parseProjectUrl(input: string): ProjectReference {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    return refuse("This is not an address.")
  }
  if (url.protocol !== "https:" || url.hostname !== "github.com" || url.port !== "") {
    return refuse("Only projects on https://github.com are supported.")
  }
  if (url.username !== "" || url.password !== "") {
    return refuse("An address with a user name or a password in it is not accepted.")
  }
  const segments = url.pathname.split("/").filter((segment) => segment !== "")
  const [kind, owner, projects, number, ...rest] = segments
  const isView = rest.length === 2 && rest[0] === "views" && NUMBER.test(rest[1] ?? "")
  if (
    !isOwnerSegment(kind) ||
    owner === undefined ||
    !LOGIN.test(owner) ||
    projects !== "projects" ||
    number === undefined ||
    !NUMBER.test(number) ||
    !(rest.length === 0 || isView)
  ) {
    return refuse("This is not the address of a GitHub Project.")
  }
  return { ownerType: OWNER_SEGMENTS[kind], owner, number: Number(number) }
}

/** The address of the project itself, without a view. */
export function projectUrl(reference: ProjectReference): string {
  const segment = reference.ownerType === "user" ? "users" : "orgs"
  return `https://github.com/${segment}/${reference.owner}/projects/${reference.number}`
}
