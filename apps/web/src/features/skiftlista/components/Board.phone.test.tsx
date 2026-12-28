/** @vitest-environment jsdom */
import { NextIntlClientProvider } from "next-intl"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest"
import en from "@/messages/en.json"
import nb from "@/messages/nb.json"
import {
  acceptSuggestions,
  approveSimultaneousWork,
  movePlacement,
  placeVolunteer,
  removePlacement,
  setPlacementTimes,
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
  approveSimultaneousWork: vi.fn(),
  placeVolunteer: vi.fn(),
  removePlacement: vi.fn(),
  setPlacementTimes: vi.fn(),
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
          groupName="Stjernesalen"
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
it("lets a Planner cancel withdrawal and shows a refusal after confirmation", async () => {
  vi.mocked(setWeekState).mockResolvedValueOnce({
    ok: false,
    code: "not_permitted",
    data: {},
  })
  await show({ ...week, state: "published" })
  await click("More options")
  confirm.mockReturnValueOnce(false)
  await click("Back to draft")
  expect(setWeekState).not.toHaveBeenCalled()
  await click("Back to draft")
  expect(setWeekState).toHaveBeenCalledExactlyOnceWith({
    groupId: 7,
    week: monday,
    publish: false,
    version: 3,
  })
  expect(host.textContent).toContain("You're not allowed to do this.")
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

it("requires a fresh answer and a distinct absence approval before retrying", async () => {
  const data = structuredClone(week)
  data.state = "published"
  data.shifts[0].previous_wishes = [9]
  vi.mocked(placeVolunteer)
    .mockResolvedValueOnce({
      ok: false,
      code: "absence_approval_required",
      data: {},
    })
    .mockResolvedValueOnce({ ok: true, version: null })
  vi.mocked(approveSimultaneousWork).mockResolvedValueOnce({
    ok: true,
    version: null,
  })
  await show(data)
  await click("Replacing Ada")
  expect(host.textContent).toContain("Previous shift wishes")
  expect(host.textContent).toContain("Availability must be confirmed again")
  await click("Robin")
  expect(confirm).toHaveBeenCalledWith(
    expect.stringContaining("confirmed again"),
  )
  expect(approveSimultaneousWork).toHaveBeenCalledWith(
    7,
    expect.objectContaining({
      group_name: "Stjernesalen",
      place_id: 10,
      position: 1,
      shift_id: 5,
      version: 3,
    }),
    9,
  )
  expect(placeVolunteer).toHaveBeenCalledTimes(2)
  expect(placeVolunteer).toHaveBeenLastCalledWith({
    placeId: 10,
    volunteerId: 9,
    override: false,
    version: 3,
  })
})

it("shows a current Ask once before historical Wishes", async () => {
  const data = structuredClone(week)
  data.state = "published"
  data.shifts[0].requested_by = [9]
  data.shifts[0].previous_wishes = [9, 19]
  pool.push({ ...pool[0], name: "Alex", volunteer_id: 19 })
  onTestFinished(() => {
    pool.pop()
  })
  await show(data)
  await click("Replacing Ada")
  const content = host.textContent ?? ""
  expect(content.indexOf("Robin")).toBeGreaterThan(-1)
  expect(content.indexOf("Previous shift wishes")).toBeGreaterThan(
    content.indexOf("Robin"),
  )
  expect(content.indexOf("Alex")).toBeGreaterThan(
    content.indexOf("Previous shift wishes"),
  )
  expect(content.match(/Robin/g)).toHaveLength(1)
})

it("copies only the chosen vacancy, without a Placement or Absence message", async () => {
  const data = structuredClone(week)
  data.state = "published"
  data.shifts[0].places[0].placements[0].absence_message = "private"
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  })
  onTestFinished(() => {
    Reflect.deleteProperty(navigator, "clipboard")
  })
  await show(data)
  await click("Replacing Ada")
  await click("Copy place for approval")
  expect(JSON.parse(writeText.mock.calls[0][0])).toEqual({
    group_name: "Stjernesalen",
    group_id: 7,
    place_id: 10,
    position: 1,
    place_kind: "skjenker",
    version: 3,
    shift_id: 5,
    starts_at: data.shifts[0].starts_at,
    ends_at: data.shifts[0].ends_at,
  })
})

it("rejects a number and confirms workplace, time and Place before granting elsewhere", async () => {
  const data = structuredClone(week)
  data.state = "published"
  const target = {
    group_name: "Grøndahls",
    group_id: 8,
    place_id: 11,
    position: 2,
    place_kind: "skjenker",
    version: 7,
    shift_id: 6,
    starts_at: "2026-12-14T21:00:00Z",
    ends_at: "2026-12-15T01:00:00Z",
  }
  vi.stubGlobal(
    "prompt",
    vi.fn().mockReturnValueOnce("11").mockReturnValue(JSON.stringify(target)),
  )
  vi.mocked(approveSimultaneousWork).mockResolvedValue({
    ok: true,
    version: null,
  })
  await show(data)
  await click("Approve simultaneous work")
  expect(approveSimultaneousWork).not.toHaveBeenCalled()
  confirm.mockReturnValueOnce(false)
  await click("Approve simultaneous work")
  expect(approveSimultaneousWork).not.toHaveBeenCalled()
  expect(confirm).toHaveBeenCalledWith(
    expect.stringMatching(
      /Robin.*Grøndahls.*2026-12-14 22:00.*2026-12-15 02:00.*2 .*place 11/,
    ),
  )
  await click("Approve simultaneous work")
  expect(approveSimultaneousWork).toHaveBeenCalledWith(7, target, 9)
  expect(placeVolunteer).not.toHaveBeenCalled()
})

it("refreshes a withdrawn Ask and permits a new manual choice", async () => {
  const data = structuredClone(week)
  data.state = "published"
  data.shifts[0].requested_by = [9]
  data.shifts[0].ask_revisions = { 9: "original" }
  vi.mocked(placeVolunteer)
    .mockResolvedValueOnce({
      ok: false,
      code: "wish_changed",
      data: { shift_id: 5 },
    })
    .mockResolvedValueOnce({ ok: true, version: 4 })
  await show(data)
  await click("Replacing Ada")
  await click("Robin")
  expect(placeVolunteer).toHaveBeenCalledWith({
    placeId: 10,
    volunteerId: 9,
    version: 3,
    override: false,
    fromAsk: true,
    askRevision: "original",
  })
  expect(router.refresh).toHaveBeenCalledOnce()
  expect(host.textContent).toContain("Interest in this shift has changed")
  const refreshed = structuredClone(data)
  refreshed.shifts[0].requested_by = []
  await show(refreshed)
  expect(placeVolunteer).toHaveBeenCalledOnce()
  await click("Robin")
  expect(placeVolunteer).toHaveBeenLastCalledWith({
    placeId: 10,
    volunteerId: 9,
    version: 3,
    override: false,
  })
})

function withAsk(revision = "original") {
  const data = structuredClone(week)
  data.state = "published"
  data.shifts[0].requested_by = [9]
  data.shifts[0].ask_revisions = { 9: revision }
  return data
}

it.each([
  ["person", "withdrawn"],
  ["person", "replaced"],
  ["place", "withdrawn"],
  ["place", "replaced"],
])(
  "requires a fresh %s-first choice after the Ask is %s",
  async (order, change) => {
    vi.mocked(placeVolunteer).mockResolvedValue({ ok: true, version: 4 })
    await show(withAsk())
    const person = order === "person"
    if (person) {
      await click("More options")
      await click("Full planning")
      await click("Robin")
    } else await click("Replacing Ada")
    const refreshed = withAsk("new")
    if (change === "withdrawn") {
      refreshed.shifts[0].requested_by = []
      refreshed.shifts[0].ask_revisions = {}
    }
    await show(refreshed)
    await click(person ? "Place Robin as" : "Robin")
    expect(placeVolunteer).not.toHaveBeenCalled()
    expect(host.textContent).toContain("Interest in this shift has changed")
    await click("Robin")
    if (person) await click("Place Robin as")
    expect(placeVolunteer).toHaveBeenCalledExactlyOnceWith({
      placeId: 10,
      volunteerId: 9,
      version: 3,
      override: false,
      ...(change === "replaced" && { fromAsk: true, askRevision: "new" }),
    })
  },
)

it("stops after approval when the original Ask was replaced", async () => {
  vi.mocked(placeVolunteer).mockResolvedValueOnce({
    ok: false,
    code: "absence_approval_required",
    data: {},
  })

  let finish!: () => void
  vi.mocked(approveSimultaneousWork).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = () => resolve({ ok: true, version: null })
      }),
  )
  await show(withAsk())
  await click("Replacing Ada")
  await click("Robin")
  await show(withAsk("new"))
  await act(async () => finish())
  expect(placeVolunteer).toHaveBeenCalledTimes(1)
  expect(vi.mocked(placeVolunteer).mock.calls[0][0].askRevision).toBe(
    "original",
  )
  await click("Robin")
  expect(placeVolunteer).toHaveBeenCalledTimes(1)
  expect(host.textContent).toContain("Interest in this shift has changed")
})

it("keeps a Place when only another Ask changes", async () => {
  vi.mocked(placeVolunteer).mockResolvedValue({ ok: true, version: 4 })
  await show(withAsk())
  await click("Replacing Ada")
  const refreshed = withAsk()
  refreshed.shifts[0].requested_by.push(8)
  refreshed.shifts[0].ask_revisions = { 9: "original", 8: "other" }
  await show(refreshed)
  await click("Robin")
  expect(placeVolunteer).toHaveBeenCalledWith(
    expect.objectContaining({ askRevision: "original" }),
  )
})

function changeTime(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event("input", { bubbles: true }))
}

for (const layout of ["phone", "desktop"]) {
  async function openTimes() {
    if (layout === "desktop") {
      vi.stubGlobal("matchMedia", () => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    }
    const data = structuredClone(week)
    const placement = data.shifts[0].places[1].placements[0]
    placement.arrives_at = `${monday}T18:00:00Z`
    placement.leaves_at = `${monday}T21:00:00Z`
    await show(data)
    await click("Times for Kim")
    return host.querySelectorAll<HTMLInputElement>('input[type="time"]')
  }

  it(`edits only Kim's Placement once on ${layout}`, async () => {
    const save =
      Promise.withResolvers<Awaited<ReturnType<typeof setPlacementTimes>>>()
    vi.mocked(setPlacementTimes).mockReturnValueOnce(save.promise)
    const [from, to] = await openTimes()
    expect(from.labels?.[0].textContent).toBe("From")
    expect(to.labels?.[0].textContent).toBe("To")
    await act(async () => {
      changeTime(from, "19:15")
      changeTime(to, "21:30")
    })
    await click("Save")
    expect(button("Save").disabled).toBe(true)
    expect(button("Whole shift").disabled).toBe(true)
    expect(button("Cancel").disabled).toBe(false)
    await click("Save")
    await act(async () => save.resolve({ ok: true, version: 4 }))
    expect(setPlacementTimes).toHaveBeenCalledExactlyOnceWith({
      placementId: 21,
      arrivesAt: `${monday}T18:15:00.000Z`,
      leavesAt: `${monday}T20:30:00.000Z`,
      version: 3,
    })
    expect(from.isConnected).toBe(false)
  })

  it(`resets Kim's Placement to the whole Shift on ${layout}`, async () => {
    vi.mocked(setPlacementTimes).mockResolvedValueOnce({ ok: true, version: 4 })
    const [from, to] = await openTimes()
    expect([from.value, to.value]).toEqual(["19:00", "22:00"])
    await click("Whole shift")
    expect(setPlacementTimes).toHaveBeenCalledExactlyOnceWith({
      placementId: 21,
      arrivesAt: null,
      leavesAt: null,
      version: 3,
    })
    expect(from.isConnected).toBe(false)
  })

  it(`discards unsaved Placement times on ${layout}`, async () => {
    const [from] = await openTimes()
    await act(async () => changeTime(from, "20:00"))
    expect(from.value).toBe("20:00")
    await click("Cancel")
    expect(from.isConnected).toBe(false)
    await click("Times for Kim")
    expect(
      host.querySelector<HTMLInputElement>('input[type="time"]')?.value,
    ).toBe("19:00")
    expect(setPlacementTimes).not.toHaveBeenCalled()
  })
}

it("keeps the original Ask when a replacement arrives during confirmation", async () => {
  const original = HTMLDialogElement.prototype.showModal
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  onTestFinished(() => {
    HTMLDialogElement.prototype.showModal = original
  })
  vi.mocked(placeVolunteer)
    .mockResolvedValueOnce({
      ok: false,
      code: "confirmation_required",
      data: {
        reasons: [{ code: "not_qualified", data: { place_kind: "skjenker" } }],
      },
    })
    .mockResolvedValueOnce({ ok: false, code: "wish_changed", data: {} })
  await show(withAsk())
  await click("Replacing Ada")
  await click("Robin")
  await show(withAsk("new"))
  await click("Place anyway")
  expect(placeVolunteer).toHaveBeenLastCalledWith({
    placeId: 10,
    volunteerId: 9,
    version: 3,
    override: true,
    fromAsk: true,
    askRevision: "original",
  })
  expect(host.textContent).toContain("Interest in this shift has changed")
})

it("will not turn an Ask without revision evidence into a manual Placement", async () => {
  const data = withAsk()
  delete data.shifts[0].ask_revisions
  await show(data)
  await click("Replacing Ada")
  await click("Robin")
  expect(placeVolunteer).not.toHaveBeenCalled()
  expect(host.textContent).toContain("Interest in this shift has changed")
})

it.each([
  ["place", "withdrawn"],
  ["place", "replaced"],
  ["person", "withdrawn"],
  ["person", "replaced"],
])(
  "retains the dispatched Ask on a %s-first retry after it is %s",
  async (order, change) => {
    const empty = withAsk()
    empty.shifts[0].requested_by = []
    empty.shifts[0].ask_revisions = {}
    vi.mocked(placeVolunteer)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ ok: true, version: 4 })
    await show(empty)
    const person = order === "person"
    if (person) {
      await click("More options")
      await click("Full planning")
      await click("Robin")
    } else await click("Replacing Ada")
    await show(withAsk())
    const finish = person ? "Place Robin as" : "Robin"
    await click(finish)
    const placement = {
      placeId: 10,
      volunteerId: 9,
      version: 3,
      override: false,
    }
    expect(placeVolunteer).toHaveBeenCalledExactlyOnceWith({
      ...placement,
      fromAsk: true,
      askRevision: "original",
    })
    await show(change === "withdrawn" ? structuredClone(empty) : withAsk("new"))
    await click(finish)
    expect(placeVolunteer).toHaveBeenCalledOnce()
    expect(host.textContent).toContain("Interest in this shift has changed")
    await click("Robin")
    if (person) await click(finish)
    expect(placeVolunteer).toHaveBeenCalledTimes(2)
    expect(placeVolunteer).toHaveBeenLastCalledWith({
      ...placement,
      ...(change === "replaced" && { fromAsk: true, askRevision: "new" }),
    })
  },
)

it("closes the Pool when a full Shift gains a Free Place and another Planner fills it", async () => {
  const full = withAsk()
  full.shifts[0].places[0].placements[0].absent = false
  await show(full)
  await click("Show who asks for the shift")
  expect(host.querySelector("aside")?.hidden).toBe(false)
  const free = structuredClone(full)
  free.version++
  free.shifts[0].places[0].placements[0].absent = true
  await show(free)
  expect(host.querySelector("aside")?.hidden).toBe(false)
  const filled = structuredClone(free)
  filled.version++
  const placements = filled.shifts[0].places[0].placements
  placements.push({
    ...placements[0],
    absent: false,
    name: "Eva",
    volunteer_id: 42,
    placement_id: 33,
  })
  await show(filled)
  expect(host.querySelector("aside")?.hidden).toBe(true)
  expect(placeVolunteer).not.toHaveBeenCalled()
})
