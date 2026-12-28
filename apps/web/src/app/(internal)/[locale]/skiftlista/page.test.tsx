import { Children, isValidElement, type ReactElement } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { Board } from "@/features/skiftlista/components/Board"
import { loadBoard } from "@/features/skiftlista/server/board"
import SkiftlistaPage from "./page"

const session = vi.hoisted(() => vi.fn(() => "first"))
vi.mock("@/features/skiftlista/server/personal", () => ({
  boardSessionKey: session,
}))
vi.mock("@/i18n/navigation", () => ({ Link: "a", useRouter: vi.fn() }))
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
}))
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn() }))
vi.mock("@/features/skiftlista/components/Board", () => ({ Board: () => null }))
vi.mock("@/features/skiftlista/components/SkiftlistaNotice", () => ({
  SkiftlistaNotice: () => null,
}))
vi.mock("@/features/skiftlista/components/WeekHeader", () => ({
  WeekHeader: () => null,
}))
vi.mock("@/features/skiftlista/server/board", () => ({ loadBoard: vi.fn() }))
vi.mock("@/lib/app-locale", () => ({
  activateRequestLocale: vi.fn(),
  resolvePageLocale: async () => "nb",
}))
vi.mock("@/lib/sanity/fetch/shared", () => ({
  getOsloDateString: () => "2027-01-13",
}))

async function boardKey(bar: number, uke: string, forslag?: string) {
  const page: ReactElement<{ children: React.ReactNode }> =
    await SkiftlistaPage({
      params: Promise.resolve({ locale: "nb" }),
      searchParams: Promise.resolve({ bar: String(bar), uke, forslag }),
    })
  const board = Children.toArray(page.props.children).find(
    child => isValidElement(child) && child.type === Board,
  )
  return (board as ReactElement).key
}

describe("SkiftlistaPage", () => {
  beforeEach(() => {
    vi.mocked(loadBoard).mockImplementation(
      async ({ groupId, week }) =>
        ({
          status: "ready",
          group: { group_id: groupId, name: "Baren" },
          groups: [],
          week: { group_id: groupId, week_start: week, shifts: [] },
          pool: [],
          suggestionRequest: Promise.resolve([]),
        }) as unknown as Awaited<ReturnType<typeof loadBoard>>,
    )
  })

  it("resets selections when another account opens the same Week", async () => {
    const key = await boardKey(7, "2027-01-11")
    session.mockReturnValueOnce("second")
    expect(await boardKey(7, "2027-01-11")).not.toBe(key)
  })

  it("starts the board afresh for another week or bar, not for suggestions", async () => {
    const key = await boardKey(7, "2027-01-11")
    expect(await boardKey(7, "2027-01-18")).not.toBe(key)
    expect(await boardKey(9, "2027-01-11")).not.toBe(key)
    expect(await boardKey(7, "2027-01-11", "1")).toBe(key)
  })
})
