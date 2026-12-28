import { afterEach, expect, it, vi } from "vitest"
import { POST } from "./route"

const { capture, failure } = vi.hoisted(() => ({
  capture: vi.fn(),
  failure: vi.fn(),
}))

vi.mock("@/lib/integrations/kvarteret-personal/base-url", () => ({
  personalAppBaseUrl: () => "https://personal.invalid",
}))
vi.mock("@/lib/observability", () => ({ injectActiveTraceContext: vi.fn() }))
vi.mock("@/lib/posthog-server", () => ({
  getPostHogClient: () => ({ capture }),
}))
vi.mock("@/lib/submission", () => ({
  captureSubmitFailure: failure,
  isSubmissionRateLimited: async () => false,
  RATE_LIMIT_ERROR: "Rate limited",
}))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

async function submit(reply: Response, page?: string) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply))
  return POST(
    new Request("https://website.invalid/api/feedback", {
      method: "POST",
      body: JSON.stringify({ message: "Test report", type: "bug", page }),
    }),
  )
}

it("acknowledges accepted feedback", async () => {
  const response = await submit(Response.json({ ok: true }))
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ ok: true })
  expect(capture).toHaveBeenCalledOnce()
  expect(failure).not.toHaveBeenCalled()
})

it.each([
  ["delivery rejection", Response.json({ ok: false, detail: "private" })],
  ["rate limit", new Response(null, { status: 429 })],
  ["service failure", Response.json({ ok: true }, { status: 503 })],
  ["missing result", Response.json({})],
  ["invalid JSON", new Response("private")],
])("does not confirm a Personal %s", async (_, reply) => {
  const response = await submit(reply)
  expect(response.status).toBe(502)
  expect(await response.json()).toEqual({ detail: "Failed to submit feedback" })
  expect(capture).not.toHaveBeenCalled()
  expect(failure).toHaveBeenCalledOnce()
})

it.each([
  "skiftlista /skiftlista",
  "skiftlista /nb/skiftlista",
  "skiftlista /en/skiftlista",
  "/skiftlista",
  "/nb/skiftlista",
  "/en/skiftlista",
])(
  "forwards %s to Personal without tracking delivery or refusal",
  async path => {
    const page = `${path}?bar=7&uke=2026-12-14`
    for (const ok of [true, false]) {
      const response = await submit(Response.json({ ok }), page)
      expect(response.status).toBe(ok ? 200 : 502)
      const [, request] = vi.mocked(fetch).mock.calls[0]
      expect(JSON.parse(String(request?.body))).toMatchObject({
        page,
        message: "Test report",
      })
    }
    expect(capture).not.toHaveBeenCalled()
    expect(failure).not.toHaveBeenCalled()
  },
)

it("keeps ordinary feedback analytics and requires a positive acknowledgement", async () => {
  const page = "/events"
  const accepted = await submit(Response.json({ ok: true }), page)
  expect(accepted.status).toBe(200)
  expect(capture).toHaveBeenCalledWith(
    expect.objectContaining({
      event: "feedback_submitted",
      properties: expect.objectContaining({ page }),
    }),
  )
  const refused = await submit(Response.json({ ok: "true" }), page)
  expect(refused.status).toBe(502)
  expect(capture).toHaveBeenCalledOnce()
  expect(failure).toHaveBeenCalledOnce()
})

it("still acknowledges a delivered report if analytics throws", async () => {
  capture.mockImplementationOnce(() => {
    throw Error("Analytics unavailable")
  })
  const response = await submit(Response.json({ ok: true }), "/events")
  expect(capture).toHaveBeenCalledOnce()
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ ok: true })
  expect(failure).not.toHaveBeenCalled()
})
