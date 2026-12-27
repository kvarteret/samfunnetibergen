import { beforeEach, expect, it, vi } from "vitest"
import { checkWeek } from "./checkWeek"

const read = vi.hoisted(() => vi.fn())
vi.mock("../server/personal", () => ({
  callShifts: read,
  boardSessionKey: async () => "current",
}))

const start = "2026-12-14"
beforeEach(() => read.mockReset())

it("does not read a previous session's Week or follow a fallback Group", async () => {
  expect(await checkWeek("old", 7, start)).toBeNull()
  expect(read).not.toHaveBeenCalled()
  read.mockResolvedValueOnce({ ok: true, data: [{ group_id: 8 }] })
  expect(await checkWeek("current", 7, start)).toBeNull()
  expect(read).toHaveBeenCalledExactlyOnceWith("/groups", expect.anything())
})
it.each([
  [7, start, 5],
  [8, start, null],
  [7, "2026-12-21", null],
] as const)(
  "only confirms the requested Group and Week (%s, %s)",
  async (group_id, week_start, expected) => {
    read
      .mockResolvedValueOnce({ ok: true, data: [{ group_id: 7 }] })
      .mockResolvedValueOnce({
        ok: true,
        data: { group_id, week_start, version: 5 },
      })
    expect(await checkWeek("current", 7, start)).toBe(expected)
    expect(read).toHaveBeenLastCalledWith(
      "/groups/7/weeks/2026-12-14",
      expect.anything(),
    )
  },
)
