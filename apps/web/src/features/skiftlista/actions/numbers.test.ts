import { expect, it, vi } from "vitest"
import { callShifts } from "../server/personal"
import { saveNumber } from "./numbers"

vi.mock("../server/personal", () => ({ callShifts: vi.fn() }))
it("rejects invalid overrides locally", async () => {
  for (const number of [0, -1, 1.5, 32768]) {
    expect(
      await saveNumber(2, {
        template_id: 4,
        expected_weekday: 2,
        number,
        expected: null,
      }),
    ).toBe("invalid")
  }
  expect(callShifts).not.toHaveBeenCalled()
})
it("sends the requested override with original weekday and override", async () => {
  vi.mocked(callShifts).mockResolvedValue({ ok: true, data: [], version: null })
  expect(
    await saveNumber(2, {
      template_id: 4,
      expected_weekday: 2,
      number: null,
      expected: 2,
    }),
  ).toEqual([])
  expect(callShifts).toHaveBeenCalledWith(
    "/groups/2/templates/4/number",
    expect.anything(),
    { method: "PUT", body: { expected_weekday: 2, number: null, expected: 2 } },
  )
})

it.each([
  [401, "", "login"],
  [403, "", "denied"],
  [503, "", "unavailable"],
  [422, "expected", "stale"],
  [422, "shift_number", "duplicate"],
] as const)("maps %i %s to %s", async (status, field, reason) => {
  vi.mocked(callShifts).mockResolvedValue({
    ok: false,
    status,
    code: field ? "invalid_input" : "unavailable",
    data: { field },
  })
  expect(
    await saveNumber(2, {
      template_id: 4,
      expected_weekday: 0,
      number: 3,
      expected: null,
    }),
  ).toBe(reason)
})

it("rejects invalid weekdays before calling Personal", async () => {
  vi.mocked(callShifts).mockClear()
  for (const expected_weekday of [-1, 1.5, 7]) {
    expect(
      await saveNumber(2, {
        template_id: 4,
        expected_weekday,
        number: 3,
        expected: null,
      }),
    ).toBe("invalid")
  }
  expect(callShifts).not.toHaveBeenCalled()
})
