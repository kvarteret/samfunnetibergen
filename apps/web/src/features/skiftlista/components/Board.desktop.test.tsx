/** @vitest-environment jsdom */
import { NextIntlClientProvider } from "next-intl"
import { act, useLayoutEffect } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, onTestFinished, vi } from "vitest"
import en from "@/messages/en.json"
import {
  acceptSuggestions,
  approveSimultaneousWork,
  movePlacement,
  placeVolunteer,
  removePlacement,
  setQualification,
  setWeekState,
} from "../actions/board"
import { checkWeek } from "../actions/checkWeek"
import { poolMemberSchema, type Suggestion, weekSchema } from "../domain/types"
import { Board } from "./Board"
import { useSelection } from "./useSelection"
import { WeekOperations } from "./WeekOperations"

vi.mock("../actions/checkWeek", () => ({ checkWeek: vi.fn() }))
vi.mock("@/i18n/navigation", () => ({
  Link: "a",
  useRouter: () => ({ refresh: vi.fn() }),
  usePathname: () => "/skiftlista",
}))
vi.mock("../actions/board", () => ({
  acceptSuggestions: vi.fn(),
  approveSimultaneousWork: vi.fn(),
  movePlacement: vi.fn(),
  placeVolunteer: vi.fn(),
  removePlacement: vi.fn(),
  setQualification: vi.fn(),
  setWeekState: vi.fn(),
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
      starts_at: "2026-12-14T17:00:00Z",
      ends_at: "2026-12-14T22:00:00Z",
      cancelled: false,
      wish_counts: { want: 1, can: 0, cannot: 0, unanswered: 1 },
      warnings: [],
      places: [
        {
          place_id: 10,
          place_kind: "skjenker",
          position: 1,
          placements: [
            {
              placement_id: 20,
              place_id: 10,
              volunteer_id: 1,
              name: "Ada",
              arrives_at: null,
              leaves_at: null,
              absent: false,
              absence_message: null,
              wish: null,
              warnings: [],
            },
          ],
        },
        { place_id: 12, place_kind: "skjenker", position: 2, placements: [] },
      ],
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
    wishes: { 5: "want" },
    week_off: false,
    week_note: null,
    trial: null,
  }),
]

async function show(
  suggestionRequest: Promise<Suggestion[]> = Promise.resolve([]),
  volunteers = pool,
  data = week,
  phone = false,
) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("matchMedia", () => ({
    matches: phone,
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
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  const original = HTMLDialogElement.prototype.showModal
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  onTestFinished(async () => {
    await act(async () => root.unmount())
    host.remove()
    HTMLDialogElement.prototype.showModal = original
    vi.resetAllMocks()
    vi.unstubAllGlobals()
  })
  function visit(
    data: typeof week | null,
    session = "first",
    groups = [7, 8],
    request = suggestionRequest,
    currentPool = volunteers,
  ) {
    return act(async () =>
      root.render(
        <NextIntlClientProvider
          locale="en"
          messages={en}
          timeZone="Europe/Oslo"
        >
          <WeekOperations
            key={session}
            session={session}
            week={data}
            groups={groups}
          >
            {data && (
              <Board
                key={`${data.group_id}-${data.week_start}`}
                groupName="Stjernesalen"
                week={data}
                pool={currentPool}
                suggestionRequest={request}
                initiallyShown={false}
                rememberBar={false}
                now={Date.parse(monday)}
                today={monday}
                explicitWeek={false}
              />
            )}
          </WeekOperations>
        </NextIntlClientProvider>,
      ),
    )
  }
  await visit(data)
  function refresh(request: Promise<Suggestion[]>, current = data) {
    return visit(current, "first", [7, 8], request)
  }
  return { visit, refresh }
}
function button(label: string) {
  const buttons = [...document.querySelectorAll("button")].filter(
    b => !b.closest("[hidden]"),
  )
  const name = (b: HTMLButtonElement) =>
    b.getAttribute("aria-label") ?? b.textContent
  const found = buttons.find(b => name(b).startsWith(label))
  if (!found) throw Error(`Missing button: ${label}`)
  return found
}
async function click(label: string) {
  await act(async () => button(label).click())
}
it("assigns a Volunteer chosen before the Place", async () => {
  vi.mocked(placeVolunteer).mockResolvedValue({ ok: true, version: 4 })
  await show()
  await click("Robin")
  expect(placeVolunteer).not.toHaveBeenCalled()
  await click("Place Robin as Bartender")
  expect(placeVolunteer).toHaveBeenCalledExactlyOnceWith({
    placeId: 12,
    volunteerId: 9,
    override: false,
    version: 3,
  })
})

it("keeps phone confirmation and focus when choosing a Volunteer first in the full Week", async () => {
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
  vi.stubGlobal("confirm", confirm)
  vi.mocked(placeVolunteer).mockResolvedValue({ ok: true, version: 4 })
  await show(undefined, pool, week, true)
  await click("More options")
  await click("Full planning")
  await click("Robin")
  const target = button("Place Robin as Bartender")
  target.focus()
  await click("Place Robin as Bartender")
  expect(confirm).toHaveBeenCalledWith(target.getAttribute("aria-label"))
  expect(placeVolunteer).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(target)
  await click("Place Robin as Bartender")
  expect(confirm).toHaveBeenCalledTimes(2)
  expect(placeVolunteer).toHaveBeenCalledExactlyOnceWith({
    placeId: 12,
    volunteerId: 9,
    override: false,
    version: 3,
  })
})

it("places a Volunteer after choosing the Place while suggestions load", async () => {
  vi.mocked(placeVolunteer).mockResolvedValue({ ok: true, version: 4 })
  await show(new Promise(() => {}))
  expect(button("Publish week").disabled).toBe(true)
  await click("Choose Bartender")
  expect(placeVolunteer).not.toHaveBeenCalled()
  await click("Robin")
  expect(placeVolunteer).toHaveBeenCalledExactlyOnceWith({
    placeId: 12,
    volunteerId: 9,
    override: false,
    version: 3,
  })
})

it("cancels a move without saving, then moves Ada to the open Place", async () => {
  vi.mocked(movePlacement).mockResolvedValue({ ok: true, version: 4 })
  await show()
  await click("Move Ada")
  await click("Cancel")
  expect(button("Choose Bartender").disabled).toBe(false)
  expect(movePlacement).not.toHaveBeenCalled()
  expect(removePlacement).not.toHaveBeenCalled()
  expect(placeVolunteer).not.toHaveBeenCalled()
  await click("Move Ada")
  await click("Move Ada to Bartender")
  expect(movePlacement).toHaveBeenCalledExactlyOnceWith({
    placementId: 20,
    placeId: 12,
    exchange: false,
    override: false,
    version: 3,
  })
})

it("removes the selected Placement", async () => {
  vi.mocked(removePlacement).mockResolvedValue({ ok: true, version: 4 })
  await show()
  await click("Remove Ada")
  expect(removePlacement).toHaveBeenCalledExactlyOnceWith({
    placementId: 20,
    version: 3,
  })
})

it.each(["Cancel", "Place anyway"])(
  "asks before overriding a missing Qualification — %s",
  async decision => {
    vi.mocked(placeVolunteer)
      .mockResolvedValueOnce({
        ok: false,
        code: "confirmation_required",
        data: {
          reasons: [
            { code: "not_qualified", data: { place_kind: "skjenker" } },
          ],
        },
      })
      .mockResolvedValue({ ok: true, version: 4 })
    await show(Promise.resolve([]), [{ ...pool[0], qualifications: {} }])
    await click("Choose Bartender")
    await click("Robin")
    const request = { placeId: 12, volunteerId: 9, version: 3 }
    expect(placeVolunteer).toHaveBeenCalledExactlyOnceWith({
      ...request,
      override: false,
    })
    expect(document.querySelector("dialog[open]")?.textContent).toContain(
      "Not approved or in training as Bartender.",
    )
    await click(decision)
    expect(document.querySelector("dialog[open]")).toBeNull()
    if (decision === "Cancel") expect(placeVolunteer).toHaveBeenCalledTimes(1)
    else {
      expect(placeVolunteer).toHaveBeenCalledTimes(2)
      expect(placeVolunteer).toHaveBeenLastCalledWith({
        ...request,
        override: true,
      })
    }
  },
)

it("approves a Shift leader Qualification for Robin on this Bar", async () => {
  vi.mocked(setQualification).mockResolvedValue({ ok: true, version: null })
  await show()
  await click("Edit Robin")
  const group = [...document.querySelectorAll('[role="radiogroup"]')].find(
    el =>
      document.getElementById(el.getAttribute("aria-labelledby") ?? "")
        ?.textContent === "Shift leader",
  )
  const approved = [
    ...(group?.querySelectorAll<HTMLElement>('[role="radio"]') ?? []),
  ].find(el => el.textContent === "Approved")
  if (!approved) throw Error("Missing Shift leader approval")
  await act(async () => approved.click())
  expect(setQualification).toHaveBeenCalledExactlyOnceWith({
    groupId: 7,
    volunteerId: 9,
    placeKind: "skiftleder",
    status: "approved",
  })
})

const proposal: Suggestion[] = [
  {
    shift_id: 5,
    place_id: 12,
    volunteer_id: 9,
    answer: "want",
    shifts_so_far: 0,
    role: null,
  },
]
it("keeps a Pool hint separate from Week review", async () => {
  await show(Promise.resolve(proposal))
  await click("Choose Bartender")
  expect(document.body.textContent).toContain("Suggested here")
  expect(document.body.textContent).not.toContain("Accept 1 suggestion")
  await click("Publish week")
  const question = document.querySelector("dialog[open]")
  expect(question?.textContent).toContain("Show suggestions first")
  expect(question?.textContent).not.toContain(
    "Accept the suggestions and publish",
  )
  await click("Show suggestions first")
  expect(button("Choose Bartender").getAttribute("aria-label")).toContain(
    "Suggestion: Robin",
  )
  await click("Choose Bartender")
  expect(document.body.textContent).toContain("Suggestion: Robin")
  expect(button("Accept 1 suggestion").disabled).toBe(false)
  expect(acceptSuggestions).not.toHaveBeenCalled()
  expect(setWeekState).not.toHaveBeenCalled()
})

it("shows a suggestion without saving and accepts it without publishing", async () => {
  vi.mocked(acceptSuggestions).mockResolvedValue({
    ok: true,
    placed: 1,
    version: 4,
  })
  await show(Promise.resolve(proposal))
  await click("Suggest staffing")
  expect(document.body.textContent).toContain("Suggestion: Robin")
  expect(acceptSuggestions).not.toHaveBeenCalled()
  await click("Accept 1 suggestion")
  expect(acceptSuggestions).toHaveBeenCalledExactlyOnceWith({
    pairs: [{ placeId: 12, volunteerId: 9 }],
    version: 3,
  })
  expect(setWeekState).not.toHaveBeenCalled()
})

it("can cancel publication or publish the draft without taking suggestions", async () => {
  vi.mocked(setWeekState).mockResolvedValue({ ok: true, version: 4 })
  await show(Promise.resolve(proposal))
  await click("Publish week")
  expect(document.querySelector("dialog[open]")?.textContent).toContain(
    "There is 1 suggestion.",
  )
  await click("Cancel")
  expect(document.querySelector("dialog[open]")).toBeNull()
  expect(setWeekState).not.toHaveBeenCalled()
  await click("Publish week")
  expect(setWeekState).not.toHaveBeenCalled()
  await click("Publish without suggestions")
  expect(setWeekState).toHaveBeenCalledExactlyOnceWith({
    groupId: 7,
    week: monday,
    publish: true,
    version: 3,
  })
  expect(acceptSuggestions).not.toHaveBeenCalled()
})

it("publishes with the returned version when the Planner accepts and publishes", async () => {
  vi.mocked(acceptSuggestions).mockResolvedValue({
    ok: true,
    placed: 1,
    version: 8,
  })
  vi.mocked(setWeekState).mockResolvedValue({ ok: true, version: 9 })
  await show(Promise.resolve(proposal))
  await click("Publish week")
  expect(acceptSuggestions).not.toHaveBeenCalled()
  expect(setWeekState).not.toHaveBeenCalled()
  await click("Show suggestions first")
  expect(document.body.textContent).toContain("Suggestion: Robin")
  expect(acceptSuggestions).not.toHaveBeenCalled()
  expect(setWeekState).not.toHaveBeenCalled()
  await click("Publish week")
  await click("Accept the suggestions and publish")
  expect(acceptSuggestions).toHaveBeenCalledExactlyOnceWith({
    pairs: [{ placeId: 12, volunteerId: 9 }],
    version: 3,
  })
  expect(setWeekState).toHaveBeenCalledExactlyOnceWith({
    groupId: 7,
    week: monday,
    publish: true,
    version: 8,
  })
})

it("returns the displayed published Week to draft", async () => {
  vi.mocked(setWeekState).mockResolvedValue({ ok: true, version: 4 })
  await show(Promise.resolve([]), pool, { ...week, state: "published" })
  await click("Back to draft")
  expect(setWeekState).toHaveBeenCalledExactlyOnceWith({
    groupId: 7,
    week: monday,
    publish: false,
    version: 3,
  })
})

const nextWeek = { ...week, week_start: "2026-12-21" }
it("checks a lost publication only after the attempt settles, even across a failed load", async () => {
  const reply = Promise.withResolvers<never>()
  vi.mocked(setWeekState).mockReturnValueOnce(reply.promise)
  vi.mocked(checkWeek).mockResolvedValue(5)
  const { visit } = await show()
  await click("Publish week")
  await visit(nextWeek)
  expect(button("Publish week").disabled).toBe(false)
  await visit(null)
  await visit({ ...week })
  expect(button("Publish week").disabled).toBe(true)
  expect(checkWeek).not.toHaveBeenCalled()
  await act(async () => reply.reject(new Error("lost")))
  expect(checkWeek).toHaveBeenCalledExactlyOnceWith("first", 7, monday)
  await visit({ ...week, version: 4 })
  expect(button("Publish week").disabled).toBe(true)
  await visit({ ...week, state: "published", version: 5 })
  expect(button("Back to draft").disabled).toBe(false)
  expect(document.body.textContent).toContain("The week is published.")
  expect(setWeekState).toHaveBeenCalledTimes(1)
})

it("links back after a Personal timeout and only permits an explicit fresh retry", async () => {
  const reply =
    Promise.withResolvers<Awaited<ReturnType<typeof removePlacement>>>()
  vi.mocked(removePlacement)
    .mockReturnValueOnce(reply.promise)
    .mockResolvedValueOnce({ ok: false, code: "week_changed", data: {} })
  vi.mocked(checkWeek).mockResolvedValueOnce(null).mockResolvedValueOnce(4)
  const { visit } = await show()
  await click("Remove Ada")
  await visit(nextWeek)
  await act(async () =>
    reply.resolve({ ok: false, code: "unavailable", data: {} }),
  )
  const link = document.querySelector("a")
  expect(link?.getAttribute("href")).toBe("/skiftlista?bar=7&uke=2026-12-14")
  expect(link?.textContent).toContain("Stjernesalen")
  expect(button("Publish week").disabled).toBe(false)
  await visit(week)
  expect(button("Publish week").disabled).toBe(true)
  await click("Check again")
  await visit({ ...week, version: 4 })
  expect(removePlacement).toHaveBeenCalledTimes(1)
  await click("Remove Ada")
  expect(removePlacement).toHaveBeenLastCalledWith({
    placementId: 20,
    version: 4,
  })
  expect(document.body.textContent).toContain("Someone else changed")
})

it("never reconciles against a fallback Bar or carries an attempt across sessions", async () => {
  const reply = Promise.withResolvers<never>()
  vi.mocked(setWeekState).mockReturnValueOnce(reply.promise)
  const { visit } = await show()
  await click("Publish week")
  await visit({ ...week, group_id: 8 }, "first", [8])
  await act(async () => reply.reject(new Error("lost")))
  expect(document.querySelector("a[href*=bar]")).toBeNull()
  expect(button("Publish week").disabled).toBe(false)
  await visit(week, "second")
  expect(button("Publish week").disabled).toBe(false)
  expect(checkWeek).not.toHaveBeenCalled()
})

it("shows a matching Placement without attributing it, replaying it or offering undo", async () => {
  vi.mocked(placeVolunteer).mockRejectedValueOnce(new Error("reply lost"))
  vi.mocked(checkWeek).mockResolvedValueOnce(2).mockResolvedValueOnce(4)
  const { visit } = await show()
  await click("Robin")
  await click("Place Robin as Bartender")
  expect(button("Publish week").disabled).toBe(true)
  await click("Check again")
  const fresh = structuredClone(week)
  fresh.version = 4
  const [first, second] = fresh.shifts[0].places
  second.placements = [
    {
      ...first.placements[0],
      place_id: 12,
      placement_id: 33,
      volunteer_id: 9,
      name: "Robin",
    },
  ]
  await visit(fresh)
  expect(button("Remove Robin").disabled).toBe(false)
  expect(document.body.textContent).toContain("Robin is in that place.")
  expect(document.body.textContent).not.toMatch(/undo|you placed|you saved/i)
  expect(placeVolunteer).toHaveBeenCalledTimes(1)
  await visit({ ...week })
  expect(button("Publish week").disabled).toBe(true)
})

it("does not continue to publication after sign-out during acceptance", async () => {
  const reply =
    Promise.withResolvers<Awaited<ReturnType<typeof acceptSuggestions>>>()
  vi.mocked(acceptSuggestions).mockReturnValueOnce(reply.promise)
  const { visit } = await show(Promise.resolve(proposal))
  await click("Publish week")
  await click("Show suggestions first")
  await click("Publish week")
  await click("Accept the suggestions and publish")
  expect(acceptSuggestions).toHaveBeenCalledTimes(1)
  await visit(null, "signed-out")
  await visit(week, "second")
  await act(async () => reply.resolve({ ok: true, version: 4, placed: 1 }))
  expect(setWeekState).not.toHaveBeenCalled()
  expect(checkWeek).not.toHaveBeenCalled()
  expect(button("Publish week").disabled).toBe(false)
})

it("keeps an undelivered request locked until the unchanged Week is checked", async () => {
  vi.mocked(setWeekState)
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ ok: true, version: 4 })
  vi.mocked(checkWeek).mockResolvedValueOnce(3)
  const { visit } = await show()
  await click("Publish week")
  expect(button("Remove Ada").disabled).toBe(true)
  expect(button("Publish week").disabled).toBe(true)
  expect(document.body.textContent).not.toContain(en.Skiftlista.actions.working)
  await visit({ ...week })
  expect(document.body.textContent).toContain("The week is a draft.")
  expect(setWeekState).toHaveBeenCalledTimes(1)
  await click("Publish week")
  expect(setWeekState).toHaveBeenCalledTimes(2)
  expect(setWeekState).toHaveBeenLastCalledWith({
    groupId: 7,
    week: monday,
    publish: true,
    version: 3,
  })
})

it("keeps the saved suggestions and checks the interrupted publication on return", async () => {
  const reply =
    Promise.withResolvers<Awaited<ReturnType<typeof acceptSuggestions>>>()
  vi.mocked(acceptSuggestions).mockReturnValueOnce(reply.promise)
  vi.mocked(checkWeek).mockResolvedValueOnce(3).mockResolvedValueOnce(4)
  const { visit } = await show(Promise.resolve(proposal))
  await click("Publish week")
  await click("Show suggestions first")
  await click("Publish week")
  await click("Accept the suggestions and publish")
  await visit(nextWeek)
  await act(async () => reply.resolve({ ok: true, version: 4, placed: 1 }))
  expect(button("Publish week").disabled).toBe(false)
  expect(document.body.textContent).toContain(
    "Suggestions saved. Publication was not sent.",
  )
  expect(document.querySelector("a")?.getAttribute("href")).toBe(
    "/skiftlista?bar=7&uke=2026-12-14",
  )
  expect(document.querySelector("a")?.textContent).toContain("Stjernesalen")
  expect(checkWeek).not.toHaveBeenCalled()
  await visit(week)
  expect(button("Publish week").disabled).toBe(true)
  await click("Check again")
  const fresh = structuredClone(week)
  fresh.version = 4
  const [first, second] = fresh.shifts[0].places
  second.placements = [
    {
      ...first.placements[0],
      place_id: 12,
      placement_id: 33,
      volunteer_id: 9,
      name: "Robin",
    },
  ]
  await visit(fresh)
  expect(button("Remove Robin").disabled).toBe(false)
  expect(document.body.textContent).toContain("The week is a draft.")
  expect(button("Publish week").disabled).toBe(false)
  expect(setWeekState).not.toHaveBeenCalled()
  expect(acceptSuggestions).toHaveBeenCalledTimes(1)
})

it("requires a fresh choice after a late confirmation without carrying the override", async () => {
  const reply =
    Promise.withResolvers<Awaited<ReturnType<typeof placeVolunteer>>>()
  vi.mocked(placeVolunteer)
    .mockReturnValueOnce(reply.promise)
    .mockResolvedValueOnce({ ok: true, version: 5 })
  vi.mocked(checkWeek).mockResolvedValueOnce(4)
  const { visit } = await show()
  await click("Robin")
  await click("Place Robin as Bartender")
  await visit(nextWeek)
  await act(async () =>
    reply.resolve({
      ok: false,
      code: "confirmation_required",
      data: {
        reasons: [{ code: "not_qualified", data: { place_kind: "skjenker" } }],
      },
    }),
  )
  expect(button("Publish week").disabled).toBe(false)
  expect(document.body.textContent).toContain("A change needs confirmation.")
  expect(document.querySelector("a")?.textContent).toContain("Stjernesalen")
  expect(document.querySelector("a")?.getAttribute("href")).toBe(
    "/skiftlista?bar=7&uke=2026-12-14",
  )
  await visit({ ...week, group_id: 8 }, "first", [8])
  expect(document.querySelector("a")).toBeNull()
  await visit(week)
  expect(checkWeek).toHaveBeenCalledExactlyOnceWith("first", 7, monday)
  expect(button("Publish week").disabled).toBe(true)
  await visit({ ...week, version: 4 })
  expect(document.querySelector("dialog[open]")).toBeNull()
  expect(placeVolunteer).toHaveBeenCalledTimes(1)
  await click("Robin")
  await click("Place Robin as Bartender")
  expect(placeVolunteer).toHaveBeenLastCalledWith({
    placeId: 12,
    volunteerId: 9,
    override: false,
    version: 4,
  })
})

it.each(["desktop", "phone"])(
  "reports an interrupted Placement after approval on %s and requires a fresh choice",
  async layout => {
    const phone = layout === "phone"
    const data = structuredClone(week)
    if (phone) {
      data.state = "published"
      data.shifts[0].places[0].placements[0].absent = true
      data.shifts[0].previous_wishes = [9]
    }
    const approval =
      Promise.withResolvers<
        Awaited<ReturnType<typeof approveSimultaneousWork>>
      >()
    vi.stubGlobal(
      "confirm",
      vi.fn(() => true),
    )
    vi.mocked(placeVolunteer)
      .mockResolvedValueOnce({
        ok: false,
        code: "absence_approval_required",
        data: {},
      })
      .mockResolvedValueOnce({ ok: true, version: 6 })
    vi.mocked(approveSimultaneousWork).mockReturnValueOnce(approval.promise)
    vi.mocked(checkWeek).mockResolvedValueOnce(5)
    const { visit } = await show(Promise.resolve([]), pool, data, phone)
    async function choose() {
      if (phone) {
        const replace = [...document.querySelectorAll("button")].find(b =>
          (b.getAttribute("aria-label") ?? b.textContent).includes(
            "Replacing Ada",
          ),
        )
        if (!replace) throw Error("Missing replacement button")
        await act(async () => replace.click())
        await click("Robin")
      } else {
        await click("Robin")
        await click("Place Robin as Bartender")
      }
    }
    await choose()
    expect(approveSimultaneousWork).toHaveBeenCalledTimes(1)
    await visit(nextWeek)
    await act(async () => approval.resolve({ ok: true, version: null }))
    expect(document.body.textContent).toContain(
      "Approval saved. The requested placement was not saved.",
    )
    const link = document.querySelector("a")
    expect(link?.getAttribute("href")).toBe("/skiftlista?bar=7&uke=2026-12-14")
    expect(link?.textContent).toContain("Stjernesalen")
    expect(checkWeek).not.toHaveBeenCalled()
    await visit({ ...nextWeek, group_id: 8 }, "first", [8])
    expect(document.querySelector("a")).toBeNull()
    await visit(data)
    expect(checkWeek).toHaveBeenCalledExactlyOnceWith("first", 7, monday)
    await visit({ ...data, version: 4 })
    expect(document.body.textContent).toContain("Check again")
    await visit({ ...data, version: 5 })
    expect(document.body.textContent).toContain(
      en.Skiftlista.recovery.different,
    )
    expect(placeVolunteer).toHaveBeenCalledTimes(1)
    await choose()
    expect(placeVolunteer).toHaveBeenCalledTimes(2)
    expect(placeVolunteer).toHaveBeenLastCalledWith({
      placeId: phone ? 10 : 12,
      volunteerId: 9,
      override: false,
      version: 5,
    })
    expect(approveSimultaneousWork).toHaveBeenCalledTimes(1)
    expect(setWeekState).not.toHaveBeenCalled()
  },
)

it.each([
  { answer: "can" as const },
  { role: "trainer" as const },
  { shifts_so_far: 2 },
  { volunteer_id: 8 },
])("requires fresh Week review after a changed proposal %o", async change => {
  const { refresh } = await show(Promise.resolve(proposal))
  await click("Suggest staffing")
  await click("Publish week")
  const previous = button("Accept the suggestions and publish")
  const next = [{ ...proposal[0], ...change }]
  await refresh(Promise.resolve(next))
  await act(async () => previous.click())
  expect(document.querySelector("dialog")).toBeNull()
  expect(document.body.textContent).not.toContain("Accept 1 suggestion")
  await click("Publish week")
  expect(document.body.textContent).not.toContain(
    "Accept the suggestions and publish",
  )
  expect(acceptSuggestions).not.toHaveBeenCalled()
  expect(setWeekState).not.toHaveBeenCalled()
  await click("Show suggestions first")
  vi.mocked(acceptSuggestions).mockResolvedValue({
    ok: true,
    placed: 1,
    version: 4,
  })
  vi.mocked(setWeekState).mockResolvedValue({ ok: true, version: 5 })
  await click("Publish week")
  await click("Accept the suggestions and publish")
  expect(acceptSuggestions).toHaveBeenCalledExactlyOnceWith({
    pairs: [{ placeId: 12, volunteerId: next[0].volunteer_id }],
    version: 3,
  })
  expect(setWeekState).toHaveBeenCalledOnce()
})

it("suspends acceptance during refresh and ignores a late Wish", async () => {
  const { refresh } = await show(Promise.resolve(proposal))
  await click("Suggest staffing")
  let resolve!: (value: Suggestion[]) => void
  await refresh(
    new Promise(done => {
      resolve = done
    }),
  )
  expect(button("Publish week").disabled).toBe(true)
  expect(document.body.textContent).not.toContain("Accept 1 suggestion")
  await refresh(Promise.resolve([{ ...proposal[0], answer: "can" }]))
  expect(document.body.textContent).not.toContain("Accept 1 suggestion")
  await click("Suggest staffing")
  await act(async () => resolve(proposal))
  expect(document.body.textContent).toContain("Can · no shifts")
  expect(document.body.textContent).not.toContain("Want · no shifts")
  vi.mocked(acceptSuggestions).mockResolvedValue({
    ok: true,
    placed: 1,
    version: 4,
  })
  await click("Accept 1 suggestion")
  expect(acceptSuggestions).toHaveBeenCalledOnce()
  expect(setWeekState).not.toHaveBeenCalled()
})

it("retains review only for identical suggestions in the same Week version", async () => {
  const { refresh } = await show(Promise.resolve(proposal))
  await click("Suggest staffing")
  await refresh(Promise.resolve(structuredClone(proposal)))
  expect(button("Accept 1 suggestion").disabled).toBe(false)
  await refresh(Promise.resolve(proposal), { ...week, version: 4 })
  expect(document.body.textContent).not.toContain("Accept 1 suggestion")
})

it("allows manual planning when a suggestion refresh fails", async () => {
  const { refresh } = await show(Promise.resolve(proposal))
  await click("Suggest staffing")
  await click("Publish week")
  await refresh(Promise.reject(Error("offline")))
  expect(document.querySelector("dialog")).toBeNull()
  expect(document.body.textContent).not.toContain("Accept 1 suggestion")
  vi.mocked(placeVolunteer).mockResolvedValue({ ok: true, version: 4 })
  await click("Choose Bartender")
  await click("Robin")
  expect(placeVolunteer).toHaveBeenCalledOnce()
})

it("returns focus to Suggest staffing when the reviewed Wish changes", async () => {
  const { refresh } = await show(Promise.resolve(proposal))
  await click("Suggest staffing")
  await click("Publish week")
  button("Accept the suggestions and publish").focus()
  await refresh(Promise.resolve([{ ...proposal[0], answer: "can" }]))
  expect(document.activeElement).toBe(button("Suggest staffing"))
})

it("leaves focus elsewhere when the publication question becomes stale", async () => {
  const { refresh } = await show(Promise.resolve(proposal))
  await click("Publish week")
  const other = button("Robin")
  other.focus()
  await refresh(Promise.resolve([]))
  expect(document.querySelector("dialog")).toBeNull()
  expect(document.activeElement).toBe(other)
})

it("keeps the reviewed suggestion's Ask even if the Week has a newer one", async () => {
  vi.mocked(acceptSuggestions).mockResolvedValue({
    ok: false,
    code: "wish_changed",
    data: {},
    placed: 0,
  })
  const data = structuredClone(week)
  data.state = "published"
  data.shifts[0].requested_by = [9]
  data.shifts[0].ask_revisions = { 9: "replacement" }
  await show(
    Promise.resolve([{ ...proposal[0], ask_revision: "original" }]),
    pool,
    data,
  )
  await click("Suggest staffing")
  await click("Accept 1 suggestion")
  expect(acceptSuggestions).toHaveBeenCalledWith({
    pairs: [{ placeId: 12, volunteerId: 9, askRevision: "original" }],
    version: 3,
  })
})

it("requires fresh review when only the Ask revision changes", async () => {
  const first = { ...proposal[0], ask_revision: "original" }
  const { refresh } = await show(Promise.resolve([first]))
  await click("Suggest staffing")
  await click("Publish week")
  const previous = button("Accept the suggestions and publish")
  await refresh(Promise.resolve([{ ...first, ask_revision: "replacement" }]))
  await act(async () => previous.click())
  expect(document.querySelector("dialog")).toBeNull()
  expect(document.body.textContent).not.toContain("Accept 1 suggestion")
  expect(acceptSuggestions).not.toHaveBeenCalled()
  expect(setWeekState).not.toHaveBeenCalled()
})

function pressEscape(target: EventTarget = document) {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    )
  })
}

it.each(["desktop", "phone"])(
  "replaces a move with Asks and respects text entry on %s",
  async layout => {
    const data = structuredClone(week)
    data.state = "published"
    data.shifts[0].requested_by = [9]
    data.shifts[0].ask_revisions = { 9: "first" }
    await show(undefined, pool, data, layout === "phone")
    await click("Move Ada")
    await click("Show who asks")
    expect(document.body.textContent).not.toContain("Moving Ada")
    const input = document.querySelector("aside input[placeholder]")
    if (!input) throw Error("Missing Pool search")
    pressEscape(input)
    expect(document.body.textContent).toContain("Selected: Kveld")
    pressEscape()
    expect(document.body.textContent).not.toContain("Selected: Kveld")
    expect(movePlacement).not.toHaveBeenCalled()
    expect(placeVolunteer).not.toHaveBeenCalled()
  },
)

it("replaces a selected Place with a move and forgets a vanished source", async () => {
  const { visit } = await show()
  await click("Choose Bartender")
  await click("Move Ada")
  expect(document.body.textContent).not.toContain("Selected: Kveld")
  const fresh = structuredClone(week)
  fresh.shifts[0].places[0].placements[0].name = "Bob"
  await visit(fresh)
  expect(button("Move Bob to Bartender")).toBeTruthy()
  fresh.shifts[0].places[0].placements = []
  await visit(structuredClone(fresh))
  await visit(week)
  expect(button("Choose Bartender")).toBeTruthy()
  expect(movePlacement).not.toHaveBeenCalled()
})

it("forgets a Volunteer removed from the Pool even when they return", async () => {
  const { visit } = await show()
  await click("Robin")
  await visit(week, "first", [7], undefined, [])
  await visit(week)
  expect(button("Choose Bartender")).toBeTruthy()
})

it.each(["version", "occupied", "removed", "Volunteer"])(
  "dismisses an outdated confirmation after a change to %s",
  async change => {
    vi.mocked(placeVolunteer).mockResolvedValueOnce({
      ok: false,
      code: "confirmation_required",
      data: { reasons: [] },
    })
    const { visit } = await show()
    await click("Robin")
    await click("Place Robin as")
    expect(button("Place anyway")).toBeTruthy()
    const fresh = structuredClone(week)
    const places = fresh.shifts[0].places
    if (change === "version") fresh.version++
    if (change === "occupied")
      places[1].placements = [
        { ...places[0].placements[0], place_id: 12, placement_id: 30 },
      ]
    if (change === "removed") places.pop()
    await visit(
      fresh,
      "first",
      [7],
      undefined,
      change === "Volunteer" ? [] : pool,
    )
    expect(document.querySelector("dialog[open]")).toBeNull()
    expect(placeVolunteer).toHaveBeenCalledTimes(1)
  },
)

it.each(["same", "removed"])(
  "resolves a pending move against the %s source",
  async source => {
    vi.mocked(movePlacement)
      .mockResolvedValueOnce({
        ok: false,
        code: "confirmation_required",
        data: { reasons: [] },
      })
      .mockResolvedValueOnce({ ok: true, version: 4 })
    const { visit } = await show()
    await click("Move Ada")
    await click("Move Ada to Bartender")
    expect(button("Place anyway")).toBeTruthy()
    const fresh = structuredClone(week)
    if (source === "removed") fresh.shifts[0].places[0].placements = []
    await visit(fresh)
    if (source === "same") {
      await click("Place anyway")
      expect(movePlacement).toHaveBeenLastCalledWith({
        placementId: 20,
        placeId: 12,
        exchange: false,
        override: true,
        version: 3,
      })
    } else {
      expect(document.querySelector("dialog[open]")).toBeNull()
      expect(movePlacement).toHaveBeenCalledTimes(1)
    }
  },
)

it("does not reopen a confirmation after Escape while waiting for Personal", async () => {
  const response =
    Promise.withResolvers<Awaited<ReturnType<typeof placeVolunteer>>>()
  vi.mocked(placeVolunteer).mockReturnValueOnce(response.promise)
  await show()
  await click("Robin")
  await click("Place Robin as")
  pressEscape()
  await act(async () =>
    response.resolve({
      ok: false,
      code: "confirmation_required",
      data: { reasons: [] },
    }),
  )
  expect(document.querySelector("dialog[open]")).toBeNull()
  expect(button("Choose Bartender")).toBeTruthy()
  expect(placeVolunteer).toHaveBeenCalledTimes(1)
})

it.each([
  ["desktop", "Place", "escape"],
  ["phone", "Place", "escape"],
  ["desktop", "Volunteer", "escape"],
  ["phone", "Volunteer", "escape"],
  ["desktop", "Volunteer", "removed Place"],
  ["phone", "Volunteer", "removed Place"],
  ["desktop", "Place", "removed Volunteer"],
  ["phone", "Place", "removed Volunteer"],
  ["desktop", "Place", "before refusal"],
  ["phone", "Volunteer", "before refusal"],
  ["desktop", "Volunteer", "changed Ask"],
  ["phone", "Place", "withdrawn Ask"],
  ["desktop", "Place", "filled Place"],
  ["phone", "Volunteer", "changed version"],
  ["desktop", "Volunteer", "valid"],
  ["phone", "Place", "valid"],
])(
  "checks the %s %s-first choice across Absence approval — %s",
  async (layout, order, change) => {
    const data = structuredClone(week)
    data.state = "published"
    data.shifts[0].requested_by = [9]
    data.shifts[0].ask_revisions = { 9: "original" }
    const approval =
      Promise.withResolvers<
        Awaited<ReturnType<typeof approveSimultaneousWork>>
      >()
    const first =
      Promise.withResolvers<Awaited<ReturnType<typeof placeVolunteer>>>()
    const confirm = vi.fn(() => true)
    vi.stubGlobal("confirm", confirm)
    vi.mocked(checkWeek).mockResolvedValue(4)
    vi.mocked(placeVolunteer)
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ ok: true, version: 4 })
    vi.mocked(approveSimultaneousWork).mockReturnValueOnce(approval.promise)
    const phone = layout === "phone"
    const { visit } = await show(undefined, pool, data, phone)
    if (order === "Volunteer") {
      if (phone) {
        await click("More options")
        await click("Full planning")
      }
      await click("Robin")
      await click("Place Robin as")
    } else {
      await click("Choose Bartender")
      await click("Robin")
    }
    const request = {
      placeId: 12,
      volunteerId: 9,
      version: 3,
      override: false,
      fromAsk: true,
      askRevision: "original",
    }
    expect(placeVolunteer).toHaveBeenCalledExactlyOnceWith(request)
    if (change === "before refusal") pressEscape()
    await act(async () =>
      first.resolve({ ok: false, code: "absence_approval_required", data: {} }),
    )
    if (change === "before refusal") {
      expect(confirm).toHaveBeenCalledTimes(phone ? 1 : 0)
      expect(approveSimultaneousWork).not.toHaveBeenCalled()
      expect(placeVolunteer).toHaveBeenCalledTimes(1)
      return
    }
    expect(approveSimultaneousWork).toHaveBeenCalledTimes(1)
    const fresh = structuredClone(data)
    const shift = fresh.shifts[0]
    if (change === "escape") pressEscape()
    if (change === "removed Place") shift.places.pop()
    if (change === "filled Place")
      shift.places[1].placements = [
        { ...shift.places[0].placements[0], placement_id: 22, place_id: 12 },
      ]
    if (change === "changed version") fresh.version++
    if (change === "changed Ask") shift.ask_revisions = { 9: "new" }
    if (change === "withdrawn Ask") shift.requested_by = []
    if (change === "valid") {
      shift.requested_by.push(10)
      shift.ask_revisions = { 9: "original", 10: "other" }
    }
    await visit(
      fresh,
      "first",
      [7],
      undefined,
      change === "removed Volunteer" ? [] : pool,
    )
    // Restoring identical IDs cannot revive a retired request.
    if (change !== "valid") await visit(data)
    await act(async () => approval.resolve({ ok: true, version: null }))
    if (change === "valid") {
      expect(placeVolunteer).toHaveBeenCalledTimes(2)
      expect(placeVolunteer).toHaveBeenLastCalledWith(request)
      expect(checkWeek).not.toHaveBeenCalled()
    } else {
      expect(placeVolunteer).toHaveBeenCalledTimes(1)
      expect(checkWeek).toHaveBeenCalledExactlyOnceWith("first", 7, monday)
      expect(document.body.textContent).toContain(
        en.Skiftlista.recovery.placementSkipped,
      )
      await visit({ ...data, version: 4 })
      expect(document.body.textContent).toContain(
        en.Skiftlista.recovery.placementSkipped,
      )
      expect(placeVolunteer).toHaveBeenCalledTimes(1)
    }
  },
)

it("keeps the original Ask on override but never offers a stale exception", async () => {
  const data = structuredClone(week)
  data.state = "published"
  data.shifts[0].requested_by = [9]
  data.shifts[0].ask_revisions = { 9: "original" }
  const confirm = vi.fn(() => true)
  vi.stubGlobal("confirm", confirm)
  vi.mocked(placeVolunteer)
    .mockResolvedValueOnce({
      ok: false,
      code: "confirmation_required",
      data: { reasons: [] },
    })
    .mockResolvedValueOnce({
      ok: false,
      code: "absence_approval_required",
      data: {},
    })
  const { visit } = await show(undefined, pool, data)
  await click("Choose Bartender")
  await click("Robin")
  const fresh = structuredClone(data)
  fresh.shifts[0].ask_revisions = { 9: "new" }
  await visit(fresh)
  await click("Place anyway")
  expect(placeVolunteer).toHaveBeenCalledTimes(2)
  expect(placeVolunteer).toHaveBeenLastCalledWith(
    expect.objectContaining({ override: true, askRevision: "original" }),
  )
  expect(confirm).not.toHaveBeenCalled()
  expect(approveSimultaneousWork).not.toHaveBeenCalled()
})

// The Board disables new picks during a save. Exercise the selection
// boundary directly so even a replacement with identical IDs is fenced.
it("retires approval on replacement, cancellation and reselection", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const host = document.createElement("div")
  const root = createRoot(host)
  onTestFinished(async () => {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  })
  const members = new Map([[9, pool[0]]])
  let selection!: ReturnType<typeof useSelection>
  function Planner() {
    const current = useSelection(week, members)
    useLayoutEffect(() => {
      selection = current
    })
    return null
  }
  await act(async () => root.render(<Planner />))
  const choose = () => act(() => selection.chooseMember(9))
  const start = () => selection.trackPlacement(selection.choice, 12, 9)
  await choose()
  const replaced = start()
  expect(replaced.current()).toBe(true)
  await act(() =>
    selection.choosePlace({
      shift: week.shifts[0],
      place: week.shifts[0].places[1],
    }),
  )
  await choose()
  expect(replaced.current()).toBe(false)
  const cancelled = start()
  await act(() => selection.cancel())
  await choose()
  expect(cancelled.current()).toBe(false)
  const prior = start()
  const latest = start()
  prior.finish()
  expect(prior.current()).toBe(false)
  expect(latest.current()).toBe(true)
  latest.finish()
  expect(latest.current()).toBe(false)
})

function poolSearch() {
  const input = document.querySelector<HTMLInputElement>(
    'aside input[aria-label="Search by name"]',
  )
  if (!input) throw Error("Missing Pool search")
  return input
}
function searchFor(value: string) {
  const input = poolSearch()
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

const withTrial = [
  ...pool,
  {
    ...pool[0],
    name: "Rory",
    volunteer_id: 11,
    trial: { ends_on: "2026-12-24", has_trial_shift: false },
  },
]

it("keeps the Trial counter and Pool in sync through Place and version changes", async () => {
  const data = structuredClone(week)
  const places = data.shifts[0].places
  places.push({ ...places[1], place_id: 13, position: 3 })
  const { visit } = await show(undefined, withTrial, data)
  const check = (pressed: boolean) => {
    for (const label of ["1 on trial", "On trial"])
      expect(button(label).getAttribute("aria-pressed")).toBe(String(pressed))
    const list = document.querySelector("aside")?.textContent
    expect(list).toContain("Rory")
    expect(list?.includes("Robin")).toBe(!pressed)
  }
  searchFor("Ro")
  await click("1 on trial")
  check(true)
  await click("On trial")
  check(false)
  await click("On trial")
  check(true)
  await click("Choose Bartender")
  function helper() {
    const input = document.querySelector<HTMLInputElement>(
      'aside input[name="name"]',
    )
    if (!input) throw Error("Missing helper search")
    return input
  }
  helper().value = "Alex"
  const other = [
    ...document.querySelectorAll<HTMLButtonElement>(
      'button[aria-label^="Choose Bartender"]',
    ),
  ].at(-1)
  if (!other) throw Error("Missing second Place")
  await act(async () => other.click())
  expect(helper().value).toBe("")
  expect(poolSearch().value).toBe("Ro")
  helper().value = "Alex"
  await visit({ ...data, version: 4 })
  expect(helper().value).toBe("")
  expect(poolSearch().value).toBe("Ro")
  check(true)
  await click("1 on trial")
  check(false)
  expect(placeVolunteer).not.toHaveBeenCalled()
})

it.each(["Bar", "Week", "session"])(
  "resets Pool controls on a new %s",
  async change => {
    const { visit } = await show(undefined, withTrial)
    searchFor("Rory")
    await click("On trial")
    await click("Show the answers")
    await visit(
      {
        ...week,
        group_id: change === "Bar" ? 8 : 7,
        week_start: change === "Week" ? "2026-12-21" : monday,
      },
      change === "session" ? "other" : "first",
    )
    expect(poolSearch().value).toBe("")
    expect(button("On trial").getAttribute("aria-pressed")).toBe("false")
    expect(button("Robin")).toBeTruthy()
    expect(document.body.textContent).not.toContain("Sorted by answers")
  },
)

it("keeps Pool controls through hiding and planning while ranking independently of the phone date", async () => {
  await show(undefined, withTrial, week, true)
  await click("Choose Bartender")
  searchFor("Ro")
  await click("On trial")
  pressEscape()
  expect(document.querySelector("aside")?.hidden).toBe(true)
  await click("Choose Bartender")
  expect(poolSearch().value).toBe("Ro")
  expect(button("On trial").getAttribute("aria-pressed")).toBe("true")
  pressEscape()
  await click("Tue 15")
  await click("More options")
  await click("Full planning")
  await click("Show the answers")
  await click("Choose Bartender")
  expect(document.body.textContent).not.toContain("Sorted by answers")
  pressEscape()
  expect(document.body.textContent).toContain("Sorted by answers for Mon")
  expect(poolSearch().value).toBe("Ro")
  expect(button("On trial").getAttribute("aria-pressed")).toBe("true")
  await click("Day view")
  expect(button("Tue 15").getAttribute("aria-pressed")).toBe("true")
  expect(placeVolunteer).not.toHaveBeenCalled()
})

const five = Array.from({ length: 5 }, (_, i) => ({
  ...proposal[0],
  place_id: 12 + i,
  volunteer_id: 9 + i,
}))

async function acceptFive() {
  const draft = structuredClone(week)
  const shift = draft.shifts[0]
  const volunteers = five.map(({ volunteer_id, place_id }, i) => {
    if (i) shift.places.push({ ...shift.places[1], place_id, position: i + 2 })
    return { ...pool[0], volunteer_id, name: `Robin ${i}` }
  })
  const board = await show(Promise.resolve(five), volunteers, draft)
  await click("Suggest staffing")
  await click("Publish week")
  await click("Accept the suggestions and publish")
  return board
}

it("reports partial acceptance and waits for review of the remainder", async () => {
  vi.mocked(acceptSuggestions).mockResolvedValueOnce({
    ok: false,
    placed: 3,
    lastVersion: 6,
    code: "week_changed",
    data: {},
  })
  const { refresh } = await acceptFive()
  expect(document.body.textContent).toContain("Confirmed saves: 3 of 5")
  await refresh(Promise.resolve(five.slice(3)), { ...week, version: 5 })
  expect(button("Publish week").disabled).toBe(true)
  await refresh(Promise.resolve(five.slice(3)), { ...week, version: 6 })
  expect(document.body.textContent).not.toContain("Accept 2 suggestions")
  await click("Suggest staffing")
  vi.mocked(acceptSuggestions).mockResolvedValueOnce({
    ok: true,
    placed: 2,
    version: 8,
  })
  await click("Accept 2 suggestions")
  expect(acceptSuggestions).toHaveBeenCalledTimes(2)
  expect(acceptSuggestions).toHaveBeenLastCalledWith({
    pairs: [
      { placeId: 15, volunteerId: 12 },
      { placeId: 16, volunteerId: 13 },
    ],
    version: 6,
  })
  expect(setWeekState).not.toHaveBeenCalled()
})

it("counts a final save without a version and never publishes with the starting version", async () => {
  vi.mocked(acceptSuggestions).mockResolvedValueOnce({
    ok: true,
    placed: 5,
    version: null,
  })
  vi.mocked(checkWeek).mockResolvedValueOnce(3).mockResolvedValueOnce(8)
  const { refresh } = await acceptFive()
  await refresh(Promise.resolve([]), { ...week })
  expect(button("Publish week").disabled).toBe(true)
  await click("Check again")
  expect(setWeekState).not.toHaveBeenCalled()
  expect(document.body.textContent).toContain("Confirmed saves: 5 of 5")
  await refresh(Promise.resolve([]), { ...week, version: 8 })
  expect(setWeekState).not.toHaveBeenCalled()
  expect(button("Review changed week").disabled).toBe(false)
})

const refused = { ok: false as const, code: "week_changed", data: {} }
it("retries publication alone after refusal, then checks a lost reply before ending recovery", async () => {
  vi.mocked(acceptSuggestions).mockResolvedValueOnce({
    ok: true,
    placed: 5,
    version: 8,
  })
  vi.mocked(setWeekState)
    .mockResolvedValueOnce(refused)
    .mockRejectedValueOnce(Error("offline"))
  vi.mocked(checkWeek).mockResolvedValueOnce(9)
  const { refresh } = await acceptFive()
  expect(document.body.textContent).toContain("Confirmed saves: 5 of 5")
  await refresh(Promise.resolve([]), { ...week, version: 7 })
  expect(button("Publish week").disabled).toBe(true)
  await refresh(Promise.resolve(proposal), { ...week, version: 8 })
  expect(document.body.textContent).toContain("The week is a draft.")
  expect(setWeekState).toHaveBeenCalledOnce()
  await click("Publish week only")
  expect(checkWeek).toHaveBeenCalledOnce()
  expect(setWeekState).toHaveBeenLastCalledWith({
    groupId: 7,
    week: monday,
    version: 8,
    publish: true,
  })
  await refresh(Promise.resolve([]), { ...week, version: 8 })
  expect(button("Publish week").disabled).toBe(true)
  await refresh(Promise.resolve([]), {
    ...week,
    state: "published",
    version: 9,
  })
  expect(document.body.textContent).toContain("The week is published.")
  expect(document.body.textContent).not.toContain("Publish week only")
  await refresh(Promise.resolve([]), { ...week, version: 10 })
  expect(document.body.textContent).not.toContain("Review changed week")
  expect(setWeekState).toHaveBeenCalledTimes(2)
  expect(acceptSuggestions).toHaveBeenCalledOnce()
})

it("invalidates review again on another edit and sends only the reviewed version", async () => {
  vi.mocked(acceptSuggestions).mockResolvedValueOnce({
    ok: true,
    placed: 5,
    version: 8,
  })
  vi.mocked(setWeekState)
    .mockResolvedValueOnce(refused)
    .mockResolvedValueOnce(refused)
  const { refresh } = await acceptFive()
  await refresh(Promise.resolve([]), { ...week, version: 9 })
  await click("Review changed week")
  button("Publish week only")
  await refresh(Promise.resolve([]), { ...week, version: 10 })
  expect(document.body.textContent).not.toContain("Publish week only")
  await click("Review changed week")
  expect(setWeekState).toHaveBeenCalledOnce()
  await click("Publish week only")
  expect(setWeekState).toHaveBeenLastCalledWith({
    groupId: 7,
    week: monday,
    version: 10,
    publish: true,
  })
  await refresh(Promise.resolve([]), { ...week, version: 11 })
  button("Review changed week")
  expect(acceptSuggestions).toHaveBeenCalledOnce()
})

it.each(["week_version_missing", "unavailable"])(
  "checks partial %s against Personal before continuing",
  async code => {
    vi.mocked(acceptSuggestions).mockResolvedValueOnce({
      ok: false,
      code,
      data: {},
      placed: 3,
      lastVersion: 5,
    })
    vi.mocked(checkWeek).mockResolvedValueOnce(null).mockResolvedValueOnce(7)
    const { refresh } = await acceptFive()
    expect(document.body.textContent).toContain("Confirmed saves: 3 of 5")
    await click("Check again")
    await refresh(Promise.resolve([]), { ...week, version: 6 })
    expect(button("Publish week").disabled).toBe(true)
    await refresh(Promise.resolve([]), { ...week, version: 7 })
    expect(button("Publish week").disabled).toBe(false)
    expect(setWeekState).not.toHaveBeenCalled()
    expect(acceptSuggestions).toHaveBeenCalledOnce()
  },
)

it("stops after all saves when Personal already shows publication", async () => {
  vi.mocked(acceptSuggestions).mockResolvedValueOnce({
    ok: false,
    code: "week_version_missing",
    data: {},
    placed: 5,
    lastVersion: 7,
  })
  vi.mocked(checkWeek).mockResolvedValueOnce(9)
  const { refresh } = await acceptFive()
  expect(document.body.textContent).toContain("Confirmed saves: 5 of 5")
  await refresh(Promise.resolve([]), {
    ...week,
    state: "published",
    version: 9,
  })
  expect(document.body.textContent).toContain("The week is published.")
  expect(document.body.textContent).not.toContain("without a new week version")
  expect(setWeekState).not.toHaveBeenCalled()
})

async function conflictAfterReview() {
  vi.mocked(acceptSuggestions).mockResolvedValueOnce({
    ok: true,
    placed: 5,
    version: 8,
  })
  vi.mocked(setWeekState)
    .mockResolvedValue(refused)
    .mockResolvedValueOnce({ ...refused, data: { version: 9 } })
    .mockResolvedValueOnce({ ...refused, data: { version: 10 } })
  const { refresh } = await acceptFive()
  const read = (version: number, state: "draft" | "published" = "draft") =>
    refresh(Promise.resolve([]), { ...week, version, state })
  await read(9)
  await click("Review changed week")
  await click("Publish week only")
  await read(9)
  await click("Publish week")
  expect(
    vi.mocked(setWeekState).mock.calls.map(([input]) => input.version),
  ).toEqual([8, 9])
  expect(button("Publish week").disabled).toBe(true)
  expect(acceptSuggestions).toHaveBeenCalledOnce()
  return read
}

it.each([10, 11])(
  "blocks the stale read after a second conflict until draft v%i is reviewed",
  async version => {
    const read = await conflictAfterReview()
    await read(version)
    await click("Review changed week")
    expect(setWeekState).toHaveBeenCalledTimes(2)
    vi.mocked(setWeekState).mockResolvedValueOnce({
      ok: true,
      version: version + 1,
    })
    await click("Publish week only")
    expect(setWeekState).toHaveBeenLastCalledWith({
      groupId: 7,
      week: monday,
      version,
      publish: true,
    })
    expect(acceptSuggestions).toHaveBeenCalledOnce()
  },
)

it("ends recovery when the first sufficiently fresh Week is published", async () => {
  const read = await conflictAfterReview()
  await read(10, "published")
  expect(document.body.textContent).toContain("The week is published.")
  expect(document.body.textContent).not.toContain("Confirmed saves:")
  await read(11)
  expect(button("Publish week").textContent).toBe("Publish week")
  expect(setWeekState).toHaveBeenCalledTimes(2)
})

it("keeps keyboard focus on the Week review instructions before deliberate publication", async () => {
  vi.mocked(acceptSuggestions).mockResolvedValueOnce({
    ok: true,
    placed: 5,
    version: 8,
  })
  vi.mocked(setWeekState).mockResolvedValueOnce({
    ...refused,
    data: { version: 9 },
  })
  const { refresh } = await acceptFive()
  await refresh(Promise.resolve([]), { ...week, version: 9 })
  button("Review changed week").focus()
  await click("Review changed week")
  expect(document.activeElement).not.toBe(document.body)
  expect(document.activeElement?.textContent).toContain(
    "Review the updated staffing",
  )
  expect(button("Publish week only").disabled).toBe(false)
  expect(setWeekState).toHaveBeenCalledOnce()
})

it("requires fresh review after a later draft supersedes the first confirmed Week", async () => {
  const read = await conflictAfterReview()
  await read(10)
  await read(11)
  await click("Review changed week")
  button("Publish week only")
  await read(10)
  expect(button("Publish week").disabled).toBe(true)
  await click("Publish week")
  expect(setWeekState).toHaveBeenCalledTimes(2)
  await read(11)
  await click("Review changed week")
  expect(setWeekState).toHaveBeenCalledTimes(2)
  await click("Publish week only")
  expect(
    vi.mocked(setWeekState).mock.calls.map(([input]) => input.version),
  ).toEqual([8, 9, 11])
  expect(acceptSuggestions).toHaveBeenCalledOnce()
})

it("keeps the latest draft across Bar navigation until publication is confirmed", async () => {
  vi.mocked(acceptSuggestions).mockResolvedValueOnce({
    ok: true,
    placed: 5,
    version: 8,
  })
  vi.mocked(setWeekState).mockResolvedValue(refused)
  const { visit } = await acceptFive()
  await visit({ ...week, version: 8 })
  button("Publish week only")
  await visit({ ...week, version: 9 })
  await click("Review changed week")
  await visit({ ...week, group_id: 8 })
  expect(button("Publish week").disabled).toBe(false)
  await visit({ ...week, version: 8 })
  expect(button("Publish week").disabled).toBe(true)
  await click("Publish week")
  await visit({ ...week, version: 8, state: "published" })
  expect(button("Back to draft").disabled).toBe(true)
  await visit({ ...week, version: 9 })
  button("Review changed week")
  await visit({ ...week, version: 10, state: "published" })
  expect(document.body.textContent).toContain("The week is published.")
  expect(document.body.textContent).not.toContain("Confirmed saves:")
  await visit({ ...week, version: 11 })
  expect(button("Publish week").textContent).toBe("Publish week")
  expect(setWeekState).toHaveBeenCalledOnce()
  expect(acceptSuggestions).toHaveBeenCalledOnce()
})

it.each(["saving", "checking", "paused"])(
  "remembers a newer Week displayed while %s without confirming the pending publication",
  async phase => {
    vi.mocked(acceptSuggestions).mockResolvedValueOnce({
      ok: true,
      placed: 5,
      version: 8,
    })
    const reply =
      Promise.withResolvers<Awaited<ReturnType<typeof setWeekState>>>()
    const check = Promise.withResolvers<number | null>()
    vi.mocked(setWeekState)
      .mockResolvedValueOnce({ ...refused, data: { version: 9 } })
      .mockReturnValueOnce(reply.promise)
      .mockResolvedValueOnce({ ok: true, version: 13 })
    vi.mocked(checkWeek)
      .mockReturnValueOnce(check.promise)
      .mockResolvedValueOnce(10)
    const { visit } = await acceptFive()
    await visit({ ...week, version: 9 })
    await click("Review changed week")
    await click("Publish week only")
    if (phase !== "saving")
      await act(async () => reply.reject(Error("offline")))
    if (phase === "paused") await act(async () => check.resolve(null))

    const earlierPage = { ...week, version: 12 }
    await visit(earlierPage)
    expect(button("Publish week").disabled).toBe(true)
    await visit({ ...week, group_id: 8 })
    expect(button("Publish week").disabled).toBe(false)
    await visit({ ...week, version: 9 })
    if (phase === "saving")
      await act(async () =>
        reply.resolve({ ...refused, data: { version: 10 } }),
      )
    else if (phase === "checking") await act(async () => check.resolve(10))
    else await click("Check again")

    await visit({ ...week, version: 10 })
    expect(button("Publish week").disabled).toBe(true)
    await visit({ ...week, version: 11, state: "published" })
    expect(button("Back to draft").disabled).toBe(true)
    await visit(earlierPage)
    expect(button("Publish week").disabled).toBe(true)
    expect(setWeekState).toHaveBeenCalledTimes(2)
    await visit({ ...week, version: 12 })
    await click("Review changed week")
    expect(setWeekState).toHaveBeenCalledTimes(2)
    await click("Publish week only")
    expect(
      vi.mocked(setWeekState).mock.calls.map(([input]) => input.version),
    ).toEqual([8, 9, 12])
    expect(acceptSuggestions).toHaveBeenCalledOnce()
  },
)

it("guards a move and publication in the same turn while another Week remains writable", async () => {
  const reply =
    Promise.withResolvers<Awaited<ReturnType<typeof movePlacement>>>()
  vi.mocked(movePlacement).mockReturnValueOnce(reply.promise)
  vi.mocked(setWeekState).mockResolvedValue({ ok: true, version: 6 })
  const { visit } = await show()
  await click("Move Ada")
  await act(async () => {
    button("Move Ada to Bartender").click()
    button("Publish week").click()
  })
  expect(movePlacement).toHaveBeenCalledTimes(1)
  expect(setWeekState).not.toHaveBeenCalled()
  await visit(nextWeek)
  await click("Publish week")
  expect(setWeekState).toHaveBeenCalledExactlyOnceWith({
    groupId: 7,
    week: nextWeek.week_start,
    publish: true,
    version: 3,
  })
  await act(async () => reply.resolve({ ok: true, version: 5 }))
  await visit({ ...nextWeek, version: 6, state: "published" })
  expect(button("Back to draft").disabled).toBe(false)
  await visit(week)
  await visit({ ...week, version: 4 })
  expect(button("Publish week").disabled).toBe(true)
  await visit({ ...week, version: 5 })
  await click("Publish week")
  expect(setWeekState).toHaveBeenLastCalledWith({
    groupId: 7,
    week: monday,
    publish: true,
    version: 5,
  })
})

it("checks a Placement saved without a version before allowing publication", async () => {
  vi.mocked(placeVolunteer).mockResolvedValueOnce({ ok: true, version: null })
  vi.mocked(checkWeek).mockResolvedValueOnce(3).mockResolvedValueOnce(5)
  vi.mocked(setWeekState).mockResolvedValueOnce({ ok: true, version: 6 })
  const { visit } = await show()
  await click("Robin")
  await click("Place Robin as Bartender")
  expect(checkWeek).toHaveBeenCalledExactlyOnceWith("first", 7, monday)
  await visit({ ...week })
  expect(button("Publish week").disabled).toBe(true)
  await click("Check again")
  await visit({ ...week, version: 4 })
  expect(button("Publish week").disabled).toBe(true)
  await visit({ ...week, version: 5 })
  await click("Publish week")
  expect(placeVolunteer).toHaveBeenCalledTimes(1)
  expect(setWeekState).toHaveBeenCalledExactlyOnceWith({
    groupId: 7,
    week: monday,
    publish: true,
    version: 5,
  })
})

it("checks publication without a version against the last accepted Placement", async () => {
  vi.mocked(acceptSuggestions).mockResolvedValueOnce({
    ok: true,
    placed: 5,
    version: 8,
  })
  vi.mocked(setWeekState).mockResolvedValueOnce({ ok: true, version: null })
  vi.mocked(checkWeek).mockResolvedValueOnce(8).mockResolvedValueOnce(9)
  const { refresh } = await acceptFive()
  expect(document.body.textContent).toContain("Confirmed saves: 5 of 5")
  await refresh(Promise.resolve([]), { ...week, version: 8 })
  expect(button("Publish week").disabled).toBe(true)
  await click("Check again")
  await refresh(Promise.resolve([]), {
    ...week,
    version: 9,
    state: "published",
  })
  expect(button("Back to draft").disabled).toBe(false)
  expect(acceptSuggestions).toHaveBeenCalledOnce()
  expect(setWeekState).toHaveBeenCalledExactlyOnceWith({
    groupId: 7,
    week: monday,
    publish: true,
    version: 8,
  })
})

it.each(["desktop", "phone"])(
  "keeps changed Week review after cancelling a move on %s",
  async layout => {
    const phone = layout === "phone"
    vi.stubGlobal("confirm", () => true)
    vi.mocked(acceptSuggestions).mockResolvedValueOnce({
      ok: true,
      placed: 1,
      version: 8,
    })
    vi.mocked(setWeekState)
      .mockResolvedValueOnce({ ...refused, data: { version: 9 } })
      .mockResolvedValueOnce({ ok: true, version: 11 })
    vi.mocked(movePlacement).mockResolvedValueOnce({
      ok: false,
      code: "confirmation_required",
      data: { reasons: [] },
    })
    const { refresh } = await show(Promise.resolve(proposal), pool, week, phone)
    if (phone) await click("More options")
    await click("Suggest staffing")
    await click("Publish week")
    await click("Accept the suggestions and publish")
    await refresh(Promise.resolve([]), { ...week, version: 9 })
    await click("Move Ada")
    await click("Move Ada to Bartender")
    const cancel = [
      ...document.querySelectorAll<HTMLButtonElement>("dialog[open] button"),
    ].find(b => b.textContent === "Cancel")
    expect(cancel).toBeDefined()
    await act(async () => cancel?.click())
    expect(document.querySelector("dialog[open]")).toBeNull()
    expect(movePlacement).toHaveBeenCalledOnce()
    await click("Review changed week")
    if (phone) {
      await click("Day view")
      await click("More options")
      await click("Review changed week")
    }
    await refresh(Promise.resolve([]), { ...week, version: 10 })
    await click("Review changed week")
    expect(setWeekState).toHaveBeenCalledOnce()
    await click("Publish week only")
    expect(setWeekState).toHaveBeenCalledTimes(2)
    expect(setWeekState).toHaveBeenLastCalledWith({
      groupId: 7,
      week: monday,
      version: 10,
      publish: true,
    })
    expect(acceptSuggestions).toHaveBeenCalledOnce()
  },
)
