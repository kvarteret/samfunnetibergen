import { expect, it, vi } from "vitest"

import { callShifts } from "../server/personal"
import { acceptSuggestions, placeVolunteer } from "./board"

vi.mock("../server/personal", () => ({ callShifts: vi.fn() }))

const pairs = [
  { placeId: 1, volunteerId: 10 },
  { placeId: 2, volunteerId: 20 },
]

it("uses the returned Week version for the next suggestion", async () => {
  const call = vi.mocked(callShifts).mockReset()
  call.mockResolvedValueOnce({ ok: true, data: undefined, version: 5 })
  call.mockResolvedValueOnce({ ok: true, data: undefined, version: 6 })
  expect(await acceptSuggestions({ pairs, version: 4 })).toEqual({
    ok: true,
    placed: 2,
    version: 6,
  })
  expect(call.mock.calls.map(args => args[2]?.version)).toEqual([4, 5])
  expect(call.mock.calls[0][2]?.body).toMatchObject({ from_suggestion: true })
})

it.each([1, 2])(
  "stops after save %i without a Week version, including before publish",
  async count => {
    const call = vi.mocked(callShifts).mockReset()
    if (count === 2)
      call.mockResolvedValueOnce({ ok: true, data: undefined, version: 5 })
    call.mockResolvedValue({ ok: true, data: undefined, version: null })
    expect(await acceptSuggestions({ pairs, version: 4 })).toMatchObject({
      ok: false,
      placed: count,
      code: "week_version_missing",
    })
    expect(call).toHaveBeenCalledTimes(count)
  },
)

it("sends an Ask precondition only when relying on an Ask, even on override", async () => {
  const call = vi.mocked(callShifts).mockReset()
  const stale = {
    ok: false as const,
    status: 409,
    code: "wish_changed",
    data: { shift_id: 5 },
  }
  call
    .mockResolvedValueOnce(stale)
    .mockResolvedValueOnce({ ok: true, data: undefined, version: 5 })
  const input = { placeId: 2, volunteerId: 10, version: 4, override: true }
  expect(await placeVolunteer({ ...input, fromAsk: true })).toEqual({
    ok: false,
    code: "wish_changed",
    data: { shift_id: 5 },
  })
  expect(call).toHaveBeenCalledWith("/places/2/placements", null, {
    method: "POST",
    version: 4,
    body: { volunteer_id: 10, override: true, from_ask: true },
  })
  await placeVolunteer(input)
  expect(call.mock.calls[1][2]?.body).toEqual({
    volunteer_id: 10,
    override: true,
  })
})

it("passes the observed Ask to Personal on overrides and suggestions", async () => {
  const call = vi
    .mocked(callShifts)
    .mockReset()
    .mockResolvedValue({ ok: true, data: undefined, version: 5 })
  const pair = { placeId: 1, volunteerId: 9, askRevision: "a".repeat(64) }
  await placeVolunteer({ ...pair, fromAsk: true, version: 4, override: true })
  await acceptSuggestions({ pairs: [pair], version: 4 })
  expect(call.mock.calls.map(args => args[2]?.body)).toEqual([
    {
      volunteer_id: 9,
      override: true,
      from_ask: true,
      ask_revision: "a".repeat(64),
    },
    {
      volunteer_id: 9,
      override: false,
      from_suggestion: true,
      ask_revision: "a".repeat(64),
    },
  ])
})

it.each(["refusal", "disconnect"])(
  "keeps three confirmed saves after fourth %s",
  async failure => {
    const call = vi.mocked(callShifts).mockReset()
    for (const version of [5, 6, 7])
      call.mockResolvedValueOnce({ ok: true, data: undefined, version })
    if (failure === "disconnect") call.mockRejectedValueOnce(Error("offline"))
    else
      call.mockResolvedValueOnce({
        ok: false,
        status: 409,
        code: "week_changed",
        data: {},
      })
    const five = Array.from({ length: 5 }, (_, i) => ({
      placeId: i + 1,
      volunteerId: i + 10,
    }))
    expect(await acceptSuggestions({ pairs: five, version: 4 })).toMatchObject({
      ok: false,
      placed: 3,
      lastVersion: 7,
      code: failure === "disconnect" ? "unavailable" : "week_changed",
    })
    expect(call.mock.calls.map(args => args[2]?.version)).toEqual([4, 5, 6, 7])
  },
)
