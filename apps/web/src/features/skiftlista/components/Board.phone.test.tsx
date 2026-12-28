/** @vitest-environment jsdom */
import { NextIntlClientProvider } from "next-intl"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest"
import en from "@/messages/en.json"
import nb from "@/messages/nb.json"
import {
  acceptSuggestions,
  movePlacement,
  placeVolunteer,
  removePlacement,
  setWeekState,
} from "../actions/board"
import { findNextDay } from "../actions/nextDay"
import { poolMemberSchema, type Suggestion, weekSchema } from "../domain/types"
import { Board } from "./Board"

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }))
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/skiftlista",
}))
vi.mock("../actions/board", () => ({
  acceptSuggestions: vi.fn(),
  placeVolunteer: vi.fn(),
  removePlacement: vi.fn(),
  setWeekState: vi.fn(),
  movePlacement: vi.fn(),
}))
vi.mock("../actions/nextDay", () => ({ findNextDay: vi.fn() }))
const monday = "2026-12-14"
const week = weekSchema.parse({
  group_id: 7,
  week_start: monday,
  state: "draft",
  version: 3,
  changed_after_publish_at: null,
  shifts: [
    {
      shift_id: 5,
      group_id: 7,
      title: "Kveld",
      venue: "Stjernesalen",
      starts_at: `${monday}T17:00:00Z`,
      ends_at: `${monday}T22:00:00Z`,
      cancelled: false,
      wish_counts: { want: 0, can: 0, cannot: 0, unanswered: 0 },
      warnings: [],
      places: ["Ada", "Kim"].map((name, i) => ({
        place_id: 10 + i,
        place_kind: "skjenker",
        position: i + 1,
        placements: [
          {
            placement_id: 20 + i,
            place_id: 10 + i,
            volunteer_id: i + 1,
            name,
            arrives_at: null,
            leaves_at: null,
            absent: i === 0,
            absence_message: null,
            wish: null,
            warnings: [],
          },
        ],
      })),
    },
  ],
})
const pool = [
  poolMemberSchema.parse({
    name: "Robin",
    volunteer_id: 9,
    member_of: 7,
    qualifications: { skjenker: "approved" },
    shifts_this_week: 0,
    shifts_this_month: 0,
    answer_status: "done",
    wishes: {},
    week_off: false,
    week_note: null,
    trial: null,
  }),
]
let root: Root
let host: HTMLDivElement
const confirm = vi.fn()
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("matchMedia", (value: string) => ({
    matches: value.includes("max-width"),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal("confirm", confirm.mockReturnValue(true))
  host = document.createElement("div")

  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})
async function show(
  data = week,
  today = monday,
  requestedDay?: string,
  locale = "en",
  suggestions: Suggestion[] = [],
  initiallyShown = false,
) {
  await act(async () =>
    root.render(
      <NextIntlClientProvider
        locale={locale}
        messages={locale === "en" ? en : nb}
        timeZone="Europe/Oslo"
      >
        <Board
          week={data}
          pool={pool}
          suggestionRequest={Promise.resolve(suggestions)}
          initiallyShown={initiallyShown}
          rememberBar={false}
          now={Date.parse(today)}
          today={today}
          explicitWeek={!!requestedDay}
          requestedDay={requestedDay}
        />
      </NextIntlClientProvider>,
    ),
  )
}
function button(text: string) {
  const node = [...host.querySelectorAll("button")].find(b =>
    (b.getAttribute("aria-label") ?? b.textContent)?.includes(text),
  )
  if (!node) throw new Error(`Missing button ${text}`)
  return node
}
async function click(text: string) {
  await act(async () => button(text).click())
}
it("keeps the selected day on a stale replacement and closes the pool when the Place fills", async () => {
  vi.mocked(placeVolunteer).mockResolvedValue({
    ok: false,
    code: "week_changed",
    data: {},
  })
  await show()
  expect(button("Mon 14").getAttribute("aria-pressed")).toBe("true")
  await click("Replacing Ada")
  confirm.mockReturnValueOnce(false)
  await click("Robin")
  expect(placeVolunteer).not.toHaveBeenCalled()
  await click("Robin")
  expect(placeVolunteer).toHaveBeenCalledWith({
    placeId: 10,
    volunteerId: 9,
    version: 3,
    override: false,
  })
  expect(router.refresh).toHaveBeenCalledOnce()
  expect(host.textContent).toContain("Someone else")
  const updated = structuredClone(week)
  updated.version++
  updated.shifts[0].places[0].placements[0].absent = false
  await show(updated)
  expect(host.querySelector("aside")?.hidden).toBe(true)
  expect(button("Mon 14").getAttribute("aria-pressed")).toBe("true")
})
it("confirms removals and moves without dragging", async () => {
  vi.mocked(removePlacement).mockResolvedValue({ ok: true, version: 4 })
  vi.mocked(movePlacement).mockResolvedValue({ ok: true, version: 5 })
  await show()
  confirm.mockReturnValueOnce(false)
  await click("Remove Kim")
  expect(removePlacement).not.toHaveBeenCalled()
  await click("Remove Kim")
  expect(removePlacement).toHaveBeenCalledWith({ placementId: 21, version: 3 })
  await click("Move Kim")
  await click("Replacing Ada")
  expect(movePlacement).toHaveBeenCalledWith({
    placementId: 21,
    placeId: 10,
    exchange: false,
    override: false,
    version: 3,
  })
})
it("only publishes the displayed Week through More after confirmation", async () => {
  vi.mocked(setWeekState).mockResolvedValue({
    ok: false,
    code: "not_permitted",
    data: {},
  })
  await show(week, monday, undefined, "nb")
  expect(button("Publiser uka").closest("[hidden]")).toBeTruthy()
  await click("Flere valg")
  confirm.mockReturnValueOnce(false)
  await click("Publiser uka")
  expect(setWeekState).not.toHaveBeenCalled()
  await click("Publiser uka")
  expect(setWeekState).toHaveBeenCalledExactlyOnceWith({
    groupId: 7,
    week: monday,
    publish: true,
    version: 3,
  })
  expect(host.textContent).toContain("Du har ikke lov til å gjøre dette.")
  await click("Full planlegging")
  expect(button("Dagsvisning")).toBeTruthy()
})
it("respects explicit and manually chosen closed days", async () => {
  await show(week, monday, "2026-12-20")
  expect(button("Sun 20").getAttribute("aria-pressed")).toBe("true")
  await click("Tue 15")
  expect(window.location.search).toContain("dag=2026-12-15")
  expect(findNextDay).not.toHaveBeenCalled()
})
it("crosses the Week boundary after a closed Sunday", async () => {
  vi.mocked(findNextDay).mockResolvedValue({
    status: "found",
    day: "2026-12-22",
  })
  await show(week, "2026-12-20")
  expect(router.replace).toHaveBeenCalledWith(
    "/skiftlista?bar=7&dag=2026-12-22",
  )
})

it("shows a partially covered Shift without marking the day full", async () => {
  const changed = structuredClone(week)
  const shift = changed.shifts[0]
  shift.places[0].placements[0].absent = false
  shift.warnings.push({
    severity: "problem",
    code: "shift_uncovered",
    data: {
      reason: "no_skiftleder",
      starts_at: shift.starts_at,
      ends_at: shift.ends_at,
    },
  })
  await show(changed)
  expect(button("Mon 14").getAttribute("aria-label")).toContain(
    "Missing coverage",
  )
})
it("keeps the current week navigable when there is no upcoming Shift", async () => {
  vi.mocked(findNextDay).mockResolvedValue({ status: "empty" })
  await show(week, "2026-12-20")
  expect(host.textContent).toContain("2027-01-17")
  vi.mocked(findNextDay).mockResolvedValue({ status: "empty" })
  await click("Search the next four weeks")
  expect(findNextDay).toHaveBeenLastCalledWith(7, 1)
  expect(host.textContent).toContain("2027-02-14")
  await click("Mon 14")
  expect(button("Mon 14").getAttribute("aria-pressed")).toBe("true")
})
it("copies a published day's link without losing the selected day", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal("navigator", { clipboard: { writeText } })
  await show({ ...week, state: "published" })
  await click("Copy link to free places")
  expect(writeText).toHaveBeenCalledWith(
    expect.stringContaining("/appen/skift?bar=7&dag=2026-12-14"),
  )
  expect(button("Mon 14").getAttribute("aria-pressed")).toBe("true")
})
it("keeps desktop planning and the existing publish action available", async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  await show()
  expect(host.querySelector("aside")?.hidden).toBe(false)
  expect(button("Publish week").closest("[hidden]")).toBeNull()
  expect(host.textContent).not.toContain("More options")
})

async function mondayWithTuesdayProposal(initiallyShown = false) {
  const data = structuredClone(week)
  const second = structuredClone(week.shifts[0])
  second.shift_id = 6
  second.title = "Tuesday only"
  second.starts_at = "2026-12-15T17:00:00Z"
  second.ends_at = "2026-12-15T22:00:00Z"
  second.places = [{ ...second.places[0], place_id: 12, placements: [] }]
  data.shifts.push(second)
  const suggestion: Suggestion = {
    shift_id: 6,
    place_id: 12,
    volunteer_id: 9,
    answer: "want",
    shifts_so_far: 0,
    role: null,
  }
  await show(data, monday, undefined, "en", [suggestion], initiallyShown)
  await click("More options")
  expect(host.textContent).not.toContain("Tuesday only")
  expect(host.textContent).not.toContain("Accept 1 suggestion")
}
it("opens the full Week before bulk acceptance, including from the pool and on return", async () => {
  vi.mocked(acceptSuggestions).mockResolvedValue({
    ok: true,
    placed: 1,
    version: 4,
  })
  await mondayWithTuesdayProposal(true)
  await click("Replacing Ada")
  expect(host.textContent).not.toContain("Accept 1 suggestion")
  await click("Suggest staffing")
  expect(host.textContent).toContain("Tuesday only")
  expect(host.textContent).toContain("Suggestion: Robin")
  await click("Day view")
  await click("More options")
  expect(host.textContent).not.toContain("Accept 1 suggestion")
  expect(acceptSuggestions).not.toHaveBeenCalled()
  await click("Suggest staffing")
  await click("Accept 1 suggestion")
  expect(acceptSuggestions).toHaveBeenCalledExactlyOnceWith({
    pairs: [{ placeId: 12, volunteerId: 9 }],
    version: 3,
  })
})
it("requires Week review again after leaving it and never publishes refused suggestions", async () => {
  const original = HTMLDialogElement.prototype.showModal
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  onTestFinished(() => {
    HTMLDialogElement.prototype.showModal = original
  })
  vi.mocked(acceptSuggestions).mockResolvedValue({
    placed: 0,
    ok: false,
    code: "week_changed",
    data: {},
  })
  await mondayWithTuesdayProposal()
  await click("Publish week")
  expect(host.textContent).not.toContain("Accept the suggestions and publish")
  await click("Cancel")
  expect(acceptSuggestions).not.toHaveBeenCalled()
  expect(setWeekState).not.toHaveBeenCalled()
  await click("Publish week")
  await click("Show suggestions first")
  expect(host.textContent).toContain("Tuesday only")
  await click("Day view")
  await click("More options")
  await click("Publish week")
  expect(host.textContent).not.toContain("Accept the suggestions and publish")
  await click("Show suggestions first")
  await click("Publish week")
  await click("Accept the suggestions and publish")
  expect(acceptSuggestions).toHaveBeenCalledExactlyOnceWith({
    pairs: [{ placeId: 12, volunteerId: 9 }],
    version: 3,
  })
  expect(setWeekState).not.toHaveBeenCalled()
  expect(host.textContent).toContain("Someone else")
})
