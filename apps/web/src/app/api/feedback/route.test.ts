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

async function submit(reply: Response) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply))
  return POST(
    new Request("https://website.invalid/api/feedback", {
      method: "POST",
      body: JSON.stringify({ message: "Test report", type: "bug" }),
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
