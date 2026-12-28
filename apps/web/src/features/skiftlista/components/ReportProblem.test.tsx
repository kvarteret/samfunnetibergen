/** @vitest-environment jsdom */
import { NextIntlClientProvider } from "next-intl"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, onTestFinished, vi } from "vitest"
import en from "@/messages/en.json"
import { ReportProblem } from "./ReportProblem"

const report = en.Skiftlista.report
const page = "/skiftlista?bar=7&uke=2026-12-14"

async function openReport() {
  const post = vi.fn()
  const done = vi.fn()
  vi.stubGlobal("fetch", post)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  onTestFinished(async () => {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  })
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Europe/Oslo">
        <ReportProblem page={page} onDone={done} />
      </NextIntlClientProvider>,
    ),
  )
  const field = host.querySelector("textarea")
  if (!field) throw new Error("Missing feedback field")
  const write = async (text: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )?.set?.call(field, text)
      field.dispatchEvent(new Event("input", { bubbles: true }))
    })
  }
  async function click(label: string) {
    const item = Array.from(
      host.querySelectorAll<HTMLElement>('button, [role="radio"]'),
    ).find(el => el.textContent === label)
    if (!item) throw new Error(label)
    await act(async () => item.click())
  }
  return { post, done, host, field, write, click }
}

it("rejects blank feedback and closes a draft without sending", async () => {
  const { post, done, host, write, click } = await openReport()
  await write("  ")
  await click(report.send)
  expect(host.textContent).toContain(report.empty)
  await write("Draft")
  await click(report.close)
  expect(done).toHaveBeenCalledOnce()
  expect(post).not.toHaveBeenCalled()
})

it.each([
  ["bug", report.label],
  ["feature", report.ideaLabel],
])("keeps the %s and page for retry until success", async (type, label) => {
  const { post, done, host, field, write, click } = await openReport()
  post.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true })
  if (type === "feature") await click(report.kindIdea)
  expect(field.labels?.[0]?.textContent).toBe(label)
  const message = "  Test æøå  "
  await write(message)
  await click(report.send)
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(report.failed)
  expect(field.value).toBe(message)
  await click(report.send)
  expect(post).toHaveBeenCalledTimes(2)
  for (const [url, request] of post.mock.calls) {
    expect(url).toBe("/api/feedback")
    expect(request.method).toBe("POST")
    expect(JSON.parse(request.body)).toEqual({
      type,
      message,
      page: `skiftlista ${page}`,
    })
  }
  expect(field.value).toBe("")
  expect(host.textContent).toContain(report.sent)
  expect(done).not.toHaveBeenCalled()
})
