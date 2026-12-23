/** @vitest-environment jsdom */
import { NextIntlClientProvider } from "next-intl"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import en from "@/messages/en.json"
import nb from "@/messages/nb.json"
import { loadNumbers, saveNumber } from "../actions/numbers"
import { ShiftNumbers } from "./ShiftNumbers"

vi.mock("../actions/numbers", () => ({
  loadNumbers: vi.fn(),
  saveNumber: vi.fn(),
}))
const row = {
  active: true,
  template_id: 34,
  shift_number: 1,
  number_override: null,
  weekday: 2,
  start_time: "16:30:00",
  end_time: "22:00:00",
  title: "Kveld",
}
const other = { ...row, template_id: 35, title: "Dag", shift_number: 2 }
const saved = { ...row, shift_number: 3, number_override: 3 }
const load = vi.mocked(loadNumbers)
const save = vi.mocked(saveNumber)

describe.each(["nb", "en"])("weekly numbers (%s)", locale => {
  const messages = locale === "en" ? en : nb
  const t = messages.Skiftlista.numbers
  const host = document.createElement("div")
  let root: ReturnType<typeof createRoot>
  function input(index = 0) {
    return host.querySelectorAll("input")[index]
  }
  async function edit(value: string, index = 0) {
    const field = input(index)
    field.focus()
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(field, value)
      field.dispatchEvent(new Event("input", { bubbles: true }))
    })
  }
  async function submit() {
    input().focus()
    await act(async () => host.querySelector("form")?.requestSubmit())
  }
  async function reload() {
    const button = host.querySelector<HTMLButtonElement>("[data-reload]")
    expect(button).toBe(document.activeElement)
    await act(async () => button?.click())
  }
  beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    document.body.append(host)
    root = createRoot(host)
    load.mockResolvedValue([row, other])
    await act(async () =>
      root.render(
        <NextIntlClientProvider
          locale={locale}
          messages={messages}
          timeZone="Europe/Oslo"
        >
          <ShiftNumbers group={7} />
        </NextIntlClientProvider>,
      ),
    )
    const details = host.querySelector("details")
    if (!details) throw Error("No weekly schedule")
    await act(async () => {
      details.open = true
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    expect(load).toHaveBeenCalledWith(7)
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    vi.resetAllMocks()
    vi.unstubAllGlobals()
  })

  it("saves and resets Wednesday with focus and row-specific feedback", async () => {
    save
      .mockResolvedValueOnce([saved, other])
      .mockResolvedValueOnce([row, other])
    await edit("3")
    await submit()
    expect(save).toHaveBeenLastCalledWith(7, {
      template_id: 34,
      expected: null,
      expected_weekday: 2,
      number: 3,
    })
    expect(host.querySelector("[role=status]")?.textContent).toContain(
      "Kveld · 16:30–22:00",
    )
    expect(document.activeElement).toBe(input())
    await edit("")
    await submit()
    expect(save).toHaveBeenLastCalledWith(7, {
      template_id: 34,
      expected: 3,
      expected_weekday: 2,
      number: null,
    })
    expect(input().value).toBe("")
  })
  it.each([{ number_override: 4, shift_number: 4 }, { weekday: 3 }])(
    "protects the second draft when another Leader changes %o",
    async change => {
      save.mockResolvedValue([saved, { ...other, ...change }])
      await edit("5", 1)
      await edit("3")
      await submit()
      expect(input(1).value).toBe("5")
      expect(input(1).disabled).toBe(true)
      expect(host.textContent).toContain(t.conflict)
      await act(async () =>
        host.querySelectorAll("form")[1].querySelector("button")?.click(),
      )
      expect(input(1).disabled).toBe(false)
      expect(save).toHaveBeenCalledTimes(1)
    },
  )
  it("checks an uncertain save before retry and keeps unrelated drafts", async () => {
    save.mockRejectedValueOnce(Error())
    await edit("5", 1)
    await edit("3")
    await submit()
    expect(host.textContent).toContain(t.uncertain)
    expect(input().disabled).toBe(true)
    load
      .mockResolvedValueOnce("unavailable")
      .mockResolvedValueOnce([saved, other])
    await reload()
    await reload()
    expect(host.textContent).toContain(t.confirmed.split("{")[0])
    expect(input(1).value).toBe("5")
    expect(document.activeElement).toBe(input())
    expect(save).toHaveBeenCalledTimes(1)
  })
  it("retains an unconfirmed reset and retries with the original expectation", async () => {
    save
      .mockResolvedValueOnce([saved, other])
      .mockResolvedValueOnce("unavailable")
      .mockResolvedValueOnce([row, other])
    await edit("3")
    await submit()
    await edit("")
    await submit()
    load.mockResolvedValueOnce([saved, other])
    await reload()
    expect(input().value).toBe("")
    expect(host.textContent).toContain(t.check)
    await submit()
    expect(save).toHaveBeenLastCalledWith(7, {
      template_id: 34,
      expected: 3,
      expected_weekday: 2,
      number: null,
    })
  })
  it("keeps both drafts on duplicate and requires refresh on stale", async () => {
    save.mockResolvedValueOnce("duplicate").mockResolvedValueOnce("stale")
    await edit("5", 1)
    await edit("3")
    await submit()
    expect(host.textContent).toContain(t.duplicate)
    expect(document.activeElement).toBe(input())
    expect(input(1).value).toBe("5")
    await submit()
    expect(host.textContent).toContain(t.stale)
    load.mockResolvedValueOnce([{ ...row, weekday: 4 }, other])
    await reload()
    expect(input().value).toBe("3")
    expect(host.textContent).toContain(t.conflict)
    expect(document.activeElement).toBe(host.querySelector("form button"))
  })
  it("moves from an inactive draft to the next draft and then the summary", async () => {
    save.mockRejectedValueOnce(Error())
    await edit("5", 1)
    await edit("3")
    await submit()
    load.mockResolvedValueOnce([])
    await reload()
    const buttons = host.querySelectorAll("button")
    expect(buttons).toHaveLength(2)
    expect(document.activeElement).toBe(buttons[0])
    await act(async () => buttons[0].click())
    expect(document.activeElement).toBe(buttons[1])
    await act(async () => buttons[1].click())
    expect(document.activeElement).toBe(host.querySelector("summary"))
  })
  it.each(["move", "close"])(
    "respects %s during stale recovery",
    async action => {
      save.mockResolvedValueOnce("stale")
      await edit("3")
      await submit()
      const details = host.querySelector("details")
      if (!details) throw Error()
      load.mockImplementationOnce(async () => {
        if (action === "close") details.open = false
        else details.querySelector("summary")?.focus()
        return [{ ...row, weekday: 4 }, other]
      })
      await reload()
      expect(document.activeElement).toBe(
        action === "close" ? document.body : details.querySelector("summary"),
      )
    },
  )
  it.each(["login", "denied"] as const)(
    "hides protected rows on %s",
    async reason => {
      save.mockResolvedValueOnce(reason)
      await edit("3")
      await submit()
      expect(host.textContent).toContain(t[reason])
      expect(host.textContent).not.toContain("Kveld")
      expect(input()).toBeUndefined()
      await reload()
      expect(input().value).toBe("")
    },
  )

  it("respects focus moved outside while saving", async () => {
    const link = document.createElement("button")
    host.after(link)
    try {
      save.mockImplementationOnce(async () => {
        link.focus()
        return [saved, other]
      })
      await edit("3")
      await submit()
      expect(document.activeElement).toBe(link)
    } finally {
      link.remove()
    }
  })
  it("retains drafts when reopening fails and then recovers", async () => {
    await edit("5", 1)
    const details = host.querySelector("details")
    if (!details) throw Error()
    load.mockResolvedValueOnce("unavailable")
    await act(async () => {
      details.open = false
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    await act(async () => {
      details.open = true
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    expect(host.textContent).toContain(t.unavailable)
    expect(input(1).value).toBe("5")
    expect(input(1).disabled).toBe(true)
    host.querySelector<HTMLButtonElement>("[data-reload]")?.focus()
    await reload()
    expect(input(1).value).toBe("5")
    expect(input(1).disabled).toBe(false)
  })
})
