import { expect, it, vi } from "vitest"
import { callShifts } from "../server/personal"
import { findNextDay } from "./nextDay"

vi.mock("@/lib/sanity/fetch/shared", () => ({
  getOsloDateString: () => "2026-12-20",
}))
vi.mock("../server/personal", () => ({ callShifts: vi.fn() }))
const call = vi.mocked(callShifts)

it("ignores cancelled Shifts and returns the first local day in Oslo", async () => {
  call.mockReset().mockResolvedValueOnce({
    ok: true,
    version: 1,
    data: {
      group_id: 7,
      week_start: "2026-12-21",
      shifts: [
        { cancelled: true, starts_at: "2026-12-21T12:00:00Z" },
        { cancelled: false, starts_at: "2026-12-26T18:00:00Z" },
        { cancelled: false, starts_at: "2026-12-22T23:30:00Z" },
      ],
    },
  })
  expect(await findNextDay(7)).toEqual({ status: "found", day: "2026-12-23" })
  expect(call.mock.calls.map(args => args[0])).toEqual([
    "/groups/7/weeks/2026-12-21",
  ])
})
it("bounds the empty schedule search across New Year", async () => {
  call.mockReset().mockImplementation(async path => ({
    ok: true,
    version: 1,
    data: { group_id: 7, week_start: path.split("/").at(-1), shifts: [] },
  }))
  expect(await findNextDay(7)).toEqual({ status: "empty" })
  expect(call).toHaveBeenCalledTimes(4)
  expect(call.mock.calls[3][0]).toBe("/groups/7/weeks/2027-01-11")
})
it("stops on refusal rather than assuming a closed Week", async () => {
  call.mockReset().mockResolvedValue({
    ok: false,
    code: "not_permitted",
    status: 403,
    data: {},
  })
  expect(await findNextDay(0)).toEqual({ status: "unavailable" })
  expect(call).not.toHaveBeenCalled()
  expect(await findNextDay(7)).toEqual({ status: "unavailable" })
  expect(call).toHaveBeenCalledOnce()
})
it("continues after the last checked Sunday on explicit request", async () => {
  call.mockReset().mockResolvedValueOnce({
    ok: true,
    version: 1,
    data: {
      group_id: 7,
      week_start: "2027-01-18",
      shifts: [{ cancelled: false, starts_at: "2027-01-22T17:00:00Z" }],
    },
  })
  expect(await findNextDay(7, 1)).toEqual({
    status: "found",
    day: "2027-01-22",
  })
  expect(call.mock.calls[0][0]).toBe("/groups/7/weeks/2027-01-18")
})
