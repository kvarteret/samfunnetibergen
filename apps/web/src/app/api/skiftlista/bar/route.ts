import { NextResponse } from "next/server"

// This preference only selects among the groups Personal authorises.
// A Server Action setting the cookie would render and load the board twice.
export function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") !== "same-origin") {
    return new Response(null, { status: 403 })
  }
  const bar = request.headers.get("X-Skiftlista-Bar")
  if (!bar || !/^[1-9]\d*$/.test(bar) || !Number.isSafeInteger(Number(bar))) {
    return new Response(null, { status: 400 })
  }
  const response = new NextResponse(null, { status: 204 })
  response.cookies.set("skiftlista_bar", bar, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    httpOnly: true,
  })
  return response
}
