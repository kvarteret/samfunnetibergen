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
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Europe/Oslo">
        <Board
          groupName="Stjernesalen"
          week={data}
          pool={volunteers}
          suggestionRequest={suggestionRequest}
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
