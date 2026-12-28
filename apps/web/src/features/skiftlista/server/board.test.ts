import { expect, it, vi } from "vitest"
import { loadBoard } from "./board"

const read = vi.hoisted(() => vi.fn())
vi.mock("./personal", () => ({ callShifts: read }))

it("returns staffing while suggestions are held and scopes every refresh to authorised groups", async () => {
  const week = "2027-01-11"
  const params = { groupId: 2, lastUsed: null, week }
  const held = Promise.withResolvers<unknown>()
  let group = 2
  read.mockImplementation((path: string) => {
    if (path === "/groups") return { ok: true, data: [{ group_id: group }] }
    if (path.endsWith("/suggestions")) return held.promise
    if (path.endsWith(week))
      return { ok: true, data: { group_id: group, week_start: week } }
    return { ok: true, data: [] }
  })
  const first = await loadBoard(params)
  expect(first.status).toBe("ready")
  if (first.status !== "ready") throw Error(first.status)
  expect(read.mock.calls.map(([path]) => path).sort()).toEqual([
    "/groups",
    "/groups/2/weeks/2027-01-11",
    "/groups/2/weeks/2027-01-11/pool",
    "/groups/2/weeks/2027-01-11/suggestions",
  ])
  held.resolve({ ok: false, code: "unavailable" })
  expect(await first.suggestionRequest).toBeNull()

  read.mockClear()
  group = 3
  const second = await loadBoard(params)
  expect(second).toMatchObject({ status: "ready", group: { group_id: 3 } })
  expect(read.mock.calls.map(([path]) => path)).toContain(
    "/groups/3/weeks/2027-01-11/suggestions",
  )
  expect(read.mock.calls.some(([path]) => path.includes("/groups/2/"))).toBe(
    false,
  )

  read.mockClear().mockResolvedValueOnce({ ok: false, code: "not_permitted" })
  expect(await loadBoard(params)).toEqual({ status: "forbidden" })
  expect(read).toHaveBeenCalledTimes(1)
})
