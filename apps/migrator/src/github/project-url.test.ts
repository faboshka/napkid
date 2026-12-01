import { describe, expect, it } from "vitest"
import { failureOf } from "../test-support/failures.ts"
import { parseProjectUrl, projectUrl } from "./project-url.ts"

describe("parseProjectUrl", () => {
  it("reads the project of a user and of an organization", () => {
    expect(parseProjectUrl("https://github.com/users/octocat/projects/3")).toEqual({
      ownerType: "user",
      owner: "octocat",
      number: 3,
    })
    expect(parseProjectUrl("https://github.com/orgs/some-org/projects/12")).toEqual({
      ownerType: "organization",
      owner: "some-org",
      number: 12,
    })
  })

  it("takes the address of a view for its project, whatever follows the path", () => {
    const expected = { ownerType: "organization", owner: "some-org", number: 12 }
    expect(parseProjectUrl("https://github.com/orgs/some-org/projects/12/views/4")).toEqual(expected)
    expect(parseProjectUrl("https://github.com/orgs/some-org/projects/12/views/4?layout=board#x")).toEqual(expected)
    expect(parseProjectUrl("  https://github.com/orgs/some-org/projects/12/  ")).toEqual(expected)
  })

  it("refuses everything else, and says which forms it takes", () => {
    const refused = [
      "",
      "not an address",
      "github.com/users/octocat/projects/3",
      "http://github.com/users/octocat/projects/3",
      "https://github.example.com/users/octocat/projects/3",
      "https://www.github.com/users/octocat/projects/3",
      "https://api.github.com/users/octocat/projects/3",
      "https://github.com:8443/users/octocat/projects/3",
      "https://someone@github.com/users/octocat/projects/3",
      "https://someone:word@github.com/users/octocat/projects/3",
      "https://github.com/octocat/repository/projects/3",
      "https://github.com/users/octocat/projects",
      "https://github.com/users/octocat/projects/0",
      "https://github.com/users/octocat/projects/03",
      "https://github.com/users/octocat/projects/3x",
      "https://github.com/users/octocat/projects/1234567890",
      "https://github.com/users/-octocat/projects/3",
      "https://github.com/users/octo_cat/projects/3",
      "https://github.com/users/octocat/projects/3/views",
      "https://github.com/users/octocat/projects/3/views/x",
      "https://github.com/users/octocat/projects/3/settings",
      "https://github.com/Users/octocat/projects/3",
      "https://github.com/toString/octocat/projects/3",
    ]
    for (const input of refused) {
      const failure = failureOf(() => parseProjectUrl(input))
      expect(failure.code, input).toBe("PROJECT_URL_INVALID")
      expect(failure.message).toContain("https://github.com/orgs/NAME/projects/NUMBER")
    }
  })
})

describe("projectUrl", () => {
  it("gives the address of the project back", () => {
    for (const address of [
      "https://github.com/users/octocat/projects/3",
      "https://github.com/orgs/some-org/projects/12",
    ]) {
      expect(projectUrl(parseProjectUrl(address))).toBe(address)
    }
  })
})
