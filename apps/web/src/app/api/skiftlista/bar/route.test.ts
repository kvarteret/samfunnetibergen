import { expect, it } from "vitest"
import { POST } from "./route"

function remember(bar: string, site = "same-origin") {
  return POST(
    new Request("http://localhost/api/skiftlista/bar", {
      method: "POST",
      headers: { "Sec-Fetch-Site": site, "X-Skiftlista-Bar": bar },
    }),
  )
}

it("only remembers a positive Bar preference from the same origin", () => {
  expect(remember("2", "cross-site").status).toBe(403)
  expect(remember("-2").status).toBe(400)
  const response = remember("2")
  expect(response.status).toBe(204)
  expect(response.headers.get("set-cookie")).toContain("skiftlista_bar=2")
  expect(response.headers.get("set-cookie")).toContain("HttpOnly")
})
