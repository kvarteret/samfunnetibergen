import { afterEach, expect, it, vi } from "vitest"
import { weekSchema } from "../domain/types"
import { loadBoard } from "../server/board"
import { callShifts } from "../server/personal"
import * as actions from "./board"

vi.mock("server-only", () => ({}))
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "synthetic" }) }),
}))
vi.mock("@/lib/observability", () => ({ injectActiveTraceContext: vi.fn() }))
afterEach(() => {
  vi.unstubAllGlobals()
})

const pairs = [
  { placeId: 1, volunteerId: 10 },
  { placeId: 2, volunteerId: 20 },
]
function saved(etag: string) {
  return new Response(null, { status: 204, headers: { etag } })
}

it.each([
  '""',
  'W/"5"',
  "5",
  '"05"',
  '"5.0"',
  '"5e0"',
  '"9007199254740992"',
  '"3"',
  '"4"',
])("counts a save but stops before another write on ETag %s", async tag => {
  const send = vi.fn().mockResolvedValue(saved(tag))
  vi.stubGlobal("fetch", send)
  expect(await actions.acceptSuggestions({ pairs, version: 4 })).toMatchObject({
    ok: false,
    placed: 1,
    code: "week_version_missing",
  })
  expect(send).toHaveBeenCalledTimes(1)
})

it("keeps the saved count when the final Placement repeats the version", async () => {
  const send = vi
    .fn()
    .mockResolvedValueOnce(saved('"5"'))
    .mockResolvedValueOnce(saved('"5"'))
  vi.stubGlobal("fetch", send)
  expect(await actions.acceptSuggestions({ pairs, version: 4 })).toMatchObject({
    ok: false,
    placed: 2,
    code: "week_version_missing",
  })
  expect(send.mock.calls[1][1].headers["If-Match"]).toBe('"5"')
})

it("requires Week data even when Personal answers 204", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(saved('"5"')))
  expect(
    await callShifts("/groups/1/weeks/2026-12-21", weekSchema),
  ).toMatchObject({ ok: false, code: "unavailable" })
})

const week = "2026-12-21"
const request = { groupId: 99, lastUsed: null, week }
it.each([
  { group_id: 2 },
  { week_start: "2026-12-14" },
  { version: -1 },
  { version: 1.5 },
])("rejects inconsistent Personal Week %o", async change => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/groups"))
        return Response.json([{ group_id: 1, name: "Bar" }])
      if (url.endsWith(week))
        return Response.json({
          group_id: 1,
          week_start: week,
          version: 0,
          state: "draft",
          shifts: [],
          changed_after_publish_at: null,
          ...change,
        })
      return Response.json([])
    }),
  )
  expect(await loadBoard(request)).toEqual({ status: "unavailable" })
})

it.each([
  { reasons: "bad" },
  { reasons: [] },
  { reasons: [{}] },
  { reasons: [{ code: "rule", data: null }] },
])("rejects malformed confirmation reasons %j", async ({ reasons }) => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json(
        { code: "confirmation_required", data: { reasons } },
        { status: 409 },
      ),
    ),
  )
  expect(
    await actions.placeVolunteer({ ...pairs[0], version: 0, override: false }),
  ).toMatchObject({ ok: false, code: "unavailable" })
})

it.each([
  { version: undefined },
  { version: -1 },
  { version: 1.5 },
  { version: 2 ** 53 },
  { override: 1 },
  { placeId: 2 ** 53 },
])("rejects invalid Placement %o before sending", async change => {
  const send = vi.fn().mockResolvedValue(saved('"5"'))
  vi.stubGlobal("fetch", send)
  expect(
    await actions.placeVolunteer({
      ...pairs[0],
      version: 4,
      override: false,
      ...change,
    } as Parameters<typeof actions.placeVolunteer>[0]),
  ).toMatchObject({ ok: false, code: "invalid_input" })
  expect(send).not.toHaveBeenCalled()
})

it("stops at a malformed pair and retains earlier saves", async () => {
  const send = vi.fn().mockResolvedValue(saved('"5"'))
  vi.stubGlobal("fetch", send)
  expect(
    await actions.acceptSuggestions({
      pairs: [pairs[0], null as never],
      version: 4,
    }),
  ).toMatchObject({ ok: false, code: "invalid_input", placed: 1 })
  expect(send).toHaveBeenCalledTimes(1)
})

it.each([
  null,
  {},
  { pairs: null, version: 1 },
  { pairs: [], version: 0 },
  { pairs, version: -1 },
])("rejects a malformed suggestion request %o", async input => {
  const send = vi.fn().mockResolvedValue(saved('"5"'))
  vi.stubGlobal("fetch", send)
  expect(await actions.acceptSuggestions(input as never)).toMatchObject({
    ok: false,
    code: "invalid_input",
    placed: 0,
  })
  expect(send).not.toHaveBeenCalled()
})

const change = {
  placementId: 1,
  placeId: 2,
  shiftId: 3,
  groupId: 1,
  week,
  fromWeek: week,
  publish: true,
  exchange: false,
  arrivesAt: null,
  leavesAt: null,
  version: -1,
}
it.each([
  () => actions.removePlacement(change),
  () => actions.removePlace(change),
  () => actions.addSkjenkerPlace(change),
  () => actions.setPlacementTimes(change),
  () => actions.copyPreviousWeek(change),
  () => actions.movePlacement(change),
  () => actions.setWeekState(change),
  () =>
    actions.setWeekState({ ...change, version: 0, publish: "false" as never }),
  () => actions.movePlacement({ ...change, version: 0, exchange: 1 as never }),
  () => actions.movePlacement({ ...change, version: 0, override: 1 as never }),
  () =>
    actions.setVolunteerWeek({ week, volunteerId: 1, off: "false" as never }),
  () =>
    actions.setTakesTrainees({
      groupId: 1,
      volunteerId: 1,
      placeKind: "kokk",
      takesTrainees: 0 as never,
    }),
  () =>
    actions.setQualification({
      groupId: 1,
      volunteerId: 1,
      placeKind: "kokk",
      status: 1 as never,
    }),
  () =>
    actions.removeQualification({
      groupId: 1,
      volunteerId: 1,
      placeKind: "unknown" as never,
    }),
])("rejects malformed changes before sending (#%#)", async write => {
  const send = vi.fn().mockResolvedValue(saved('"5"'))
  vi.stubGlobal("fetch", send)
  expect(await write()).toMatchObject({ ok: false, code: "invalid_input" })
  expect(send).not.toHaveBeenCalled()
})

it("rejects a non-boolean Ask flag before placement", async () => {
  const send = vi.fn().mockResolvedValue(saved('"5"'))
  vi.stubGlobal("fetch", send)
  expect(
    await actions.placeVolunteer({
      ...pairs[0],
      version: 4,
      override: true,
      fromAsk: "false" as never,
    }),
  ).toMatchObject({ ok: false, code: "invalid_input" })
  expect(send).not.toHaveBeenCalled()
})

it.each(["", " ", "original", "A".repeat(64), 7, null])(
  "does not drop or forward an invalid Ask revision %j",
  async askRevision => {
    const send = vi.fn().mockResolvedValue(saved('"5"'))
    vi.stubGlobal("fetch", send)
    const pair = { ...pairs[0], askRevision: askRevision as string }
    expect(
      await actions.placeVolunteer({
        ...pair,
        version: 4,
        override: true,
        fromAsk: true,
      }),
    ).toMatchObject({ ok: false, code: "invalid_input" })
    expect(
      await actions.acceptSuggestions({ pairs: [pair], version: 4 }),
    ).toMatchObject({ ok: false, code: "invalid_input", placed: 0 })
    expect(send).not.toHaveBeenCalled()
  },
)
