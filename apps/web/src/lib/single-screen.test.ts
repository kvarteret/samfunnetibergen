import { describe, expect, it } from "vitest"
import { singleScreenRedirect } from "./single-screen"

describe("singleScreenRedirect", () => {
  it("keeps the locale home pages", () => {
    expect(singleScreenRedirect("/nb")).toBeNull()
    expect(singleScreenRedirect("/en/")).toBeNull()
  })

  it("sends every other localized page to its locale home", () => {
    expect(singleScreenRedirect("/nb/arrangementer")).toBe("/nb")
    expect(singleScreenRedirect("/en/rom/book")).toBe("/en")
    expect(singleScreenRedirect("/nb/some-page/")).toBe("/nb")
  })

  it("keeps the internal leader page", () => {
    expect(singleScreenRedirect("/nb/skiftlista")).toBeNull()
    expect(singleScreenRedirect("/en/skiftlista/")).toBeNull()
    expect(singleScreenRedirect("/nb/skiftlista-info")).toBe("/nb")
  })

  it("ignores paths outside the localized site", () => {
    expect(singleScreenRedirect("/")).toBeNull()
    expect(singleScreenRedirect("/arrangementer")).toBeNull()
    expect(singleScreenRedirect("/nbx/foo")).toBeNull()
  })
})
