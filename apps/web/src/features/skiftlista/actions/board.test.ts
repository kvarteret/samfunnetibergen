import { expect, it, vi } from "vitest"

import { callShifts } from "../server/personal"
import { acceptSuggestions } from "./board"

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
