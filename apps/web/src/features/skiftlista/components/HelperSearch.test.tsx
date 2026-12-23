// @vitest-environment jsdom
import { NextIntlClientProvider } from "next-intl"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, it, vi } from "vitest"
import messages from "@/messages/nb.json"
import { findHelper } from "../actions/helpers"
import { Board } from "./Board"

const request = vi.hoisted(() => vi.fn())
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn() }) }))
vi.mock("../server/personal", () => ({ callShifts: request }))
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  usePathname: () => "/skiftlista",
}))

afterEach(() => {
  request.mockReset()
  vi.unstubAllGlobals()
})

it("only returns one minimal result for a valid exact search", async () => {
  expect(await findHelper(0, "Ola N")).toBeNull()
  expect(await findHelper(7, "   ")).toBeNull()
  expect(await findHelper(7, "a".repeat(201))).toBeNull()
  expect(request).not.toHaveBeenCalled()
  request.mockResolvedValueOnce({ ok: false, code: "not_permitted" })
  expect(await findHelper(7, " Ola N ")).toBeNull()
  const [path, schema, options] = request.mock.calls[0]
  expect(path).toBe("/places/7/helpers")
  expect(options).toEqual({ method: "POST", body: { name: "Ola N" } })
  const person = { volunteer_id: 11, name: "Ola N" }
  expect(
    schema.safeParse([person, { ...person, volunteer_id: 12 }]).success,
  ).toBe(false)
  expect(schema.parse([{ ...person, extra: "private" }])).toEqual([person])
  request.mockResolvedValueOnce({ ok: true, data: [] })
  expect(await findHelper(7, "Ola")).toBeNull()
})

it("confirms one helper on the selected Place without adding them to the Pool", async () => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true
    },
  })
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("matchMedia", () => new EventTarget())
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
  const week = {
    group_id: 2,
    week_start: "2027-01-11",
    state: "draft" as const,
    version: 3,
    changed_after_publish_at: null,
    shifts: [
      {
        shift_id: 1,
        group_id: 2,
        title: "Kveld",
        venue: "Stjernesalen",
        starts_at: "2027-01-15T19:00:00Z",
        ends_at: "2027-01-16T02:00:00Z",
        cancelled: false,
        requested_by: [],
        warnings: [],
        wish_counts: { want: 0, can: 0, cannot: 0, unanswered: 0 },
        places: [7, 8].map(place_id => ({
          place_id,
          place_kind: "skjenker" as const,
          position: place_id - 6,
          placements:
            place_id === 8
              ? [
                  {
                    placement_id: 21,
                    place_id,
                    volunteer_id: 10,
                    name: "Kari B",
                    arrives_at: null,
                    leaves_at: null,
                    absent: true,
                    absence_message: null,
                    wish: null,
                    warnings: [],
                  },
                ]
              : [],
        })),
      },
    ],
  }
  const click = async (element: HTMLElement | null | undefined) => {
    if (!element) throw new Error("Missing board action")
    await act(async () => element.click())
  }
  const match = { ok: true, data: [{ volunteer_id: 11, name: "Ola N" }] }
  request
    .mockResolvedValueOnce(match)
    .mockResolvedValueOnce(match)
    .mockResolvedValueOnce({ ok: false, code: "overlapping_shift", data: {} })
    .mockResolvedValueOnce(match)
    .mockResolvedValueOnce(match)
    .mockResolvedValueOnce({
      ok: false,
      code: "confirmation_required",
      data: { reasons: [{ code: "not_in_pool", data: {} }] },
    })
    .mockResolvedValueOnce({ ok: true, version: 5 })
  const render = (version: number) =>
    act(async () => {
      root.render(
        <NextIntlClientProvider
          locale="nb"
          messages={messages}
          timeZone="Europe/Oslo"
        >
          <Board
            groupName="Stjernesalen"
            week={{ ...week, version }}
            pool={[]}
            suggestionRequest={Promise.resolve(null)}
            initiallyShown={false}
            rememberBar={false}
            now={Date.parse("2027-01-05")}
            today="2027-01-05"
            explicitWeek={true}
          />
        </NextIntlClientProvider>,
      )
    })
  await render(3)
  const free = host.querySelectorAll<HTMLButtonElement>(
    'button[aria-label*="Kveld"][aria-pressed]',
  )
  await click(free[0])
  const input = host.querySelector<HTMLInputElement>('input[name="name"]')
  if (!input) throw new Error("Missing helper search")
  input.value = "Ola N"
  expect(request).not.toHaveBeenCalled()
  await click(host.querySelector('form button[type="submit"]'))
  expect(request.mock.calls[0][0]).toBe("/places/7/helpers")
  await click(free[1])
  expect(host.querySelector('input[name="name"]')).not.toBeNull()
  expect(host.textContent).not.toContain("Ola N")
  await click(free[0])
  const again = host.querySelector<HTMLInputElement>('input[name="name"]')
  if (!again) throw new Error("Missing helper search")
  again.value = "Ola N"
  await click(host.querySelector('form button[type="submit"]'))
  await click(host.querySelector("form button[type=button]"))
  expect(host.textContent).toContain("Personen har et annet skift samtidig.")
  expect(host.querySelector("dialog")).toBeNull()
  expect(request).toHaveBeenCalledTimes(3)
  expect(host.querySelector("form button[type=button]")).toBeNull()
  await render(3)
  expect(host.textContent).not.toContain("Ola N")
  await click(host.querySelector('form button[type="submit"]'))
  expect(host.textContent).toContain("Ola N")

  // A newer Week can still have the same free Place selected.
  await render(4)
  expect(host.querySelector("form button[type=button]")).toBeNull()
  const refreshed = host.querySelector<HTMLInputElement>('input[name="name"]')
  if (!refreshed) throw new Error("Missing refreshed helper search")
  refreshed.value = "Ola N"
  await click(host.querySelector('form button[type="submit"]'))
  await click(host.querySelector("form button[type=button]"))
  expect(host.querySelector("dialog")?.textContent).toContain("Ola N")
  expect(host.querySelector("dialog")?.textContent).toContain(
    "ikke med i gruppen",
  )
  await click(host.querySelectorAll<HTMLButtonElement>("dialog button")[1])
  expect(
    request.mock.calls
      .slice(2)
      .map(([path, , options]) => [path, options.body, options.version]),
  ).toEqual([
    ["/places/7/placements", { volunteer_id: 11, override: false }, 3],
    ["/places/7/helpers", { name: "Ola N" }, undefined],
    ["/places/7/helpers", { name: "Ola N" }, undefined],
    ["/places/7/placements", { volunteer_id: 11, override: false }, 4],
    ["/places/7/placements", { volunteer_id: 11, override: true }, 4],
  ])
  expect(host.textContent).not.toContain("Ola N")
  await act(async () => root.unmount())
  host.remove()
})
