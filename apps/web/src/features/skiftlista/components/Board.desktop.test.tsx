/** @vitest-environment jsdom */
import { NextIntlClientProvider } from "next-intl"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, onTestFinished, vi } from "vitest"
import en from "@/messages/en.json"
import {
  acceptSuggestions,
  movePlacement,
  placeVolunteer,
  removePlacement,
  setQualification,
  setWeekState,
} from "../actions/board"
import { poolMemberSchema, type Suggestion, weekSchema } from "../domain/types"
import { Board } from "./Board"

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  usePathname: () => "/skiftlista",
}))
vi.mock("../actions/board", () => ({
  acceptSuggestions: vi.fn(),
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
) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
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
  async function refresh(request: Promise<Suggestion[]>, current = data) {
    await act(async () =>
      root.render(
        <NextIntlClientProvider
          locale="en"
          messages={en}
          timeZone="Europe/Oslo"
        >
          <Board
            groupName="Stjernesalen"
            week={current}
            pool={volunteers}
            suggestionRequest={request}
            initiallyShown={false}
            rememberBar={false}
            now={Date.parse(monday)}
            today={monday}
            explicitWeek={false}
          />
        </NextIntlClientProvider>,
      ),
    )
  }
  await refresh(suggestionRequest)
  return refresh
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

it.each([
  { answer: "can" as const },
  { role: "trainer" as const },
  { shifts_so_far: 2 },
  { volunteer_id: 8 },
])("requires fresh Week review after a changed proposal %o", async change => {
  const refresh = await show(Promise.resolve(proposal))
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
  const refresh = await show(Promise.resolve(proposal))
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
  const refresh = await show(Promise.resolve(proposal))
  await click("Suggest staffing")
  await refresh(Promise.resolve(structuredClone(proposal)))
  expect(button("Accept 1 suggestion").disabled).toBe(false)
  await refresh(Promise.resolve(proposal), { ...week, version: 4 })
  expect(document.body.textContent).not.toContain("Accept 1 suggestion")
})

it("allows manual planning when a suggestion refresh fails", async () => {
  const refresh = await show(Promise.resolve(proposal))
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
  const refresh = await show(Promise.resolve(proposal))
  await click("Suggest staffing")
  await click("Publish week")
  button("Accept the suggestions and publish").focus()
  await refresh(Promise.resolve([{ ...proposal[0], answer: "can" }]))
  expect(document.activeElement).toBe(button("Suggest staffing"))
})

it("leaves focus elsewhere when the publication question becomes stale", async () => {
  const refresh = await show(Promise.resolve(proposal))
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
  const refresh = await show(Promise.resolve([first]))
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
