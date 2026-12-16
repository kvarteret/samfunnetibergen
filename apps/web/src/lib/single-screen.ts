import { routing } from "@/i18n/routing"

// While this is on, the public site is a single screen (Roseball): the
// locale home pages render the animal picker and the shared playground, and
// every other localized page redirects to its locale's home. API routes,
// Studio, the infoskjerm, the other standalone pages and the internal leader
// page (Skiftlista) are untouched.
// Turn it off to bring the full site back.
export const SINGLE_SCREEN = true

// The one realtime room every visitor joins, whatever their locale.
export const SINGLE_SCREEN_ROOM_PATH = "/roseball"

// Localized pages that are not part of the public site: leaders plan shifts
// here, and Kvarteret Personal links to it.
const INTERNAL_PAGES = new Set(["skiftlista"])

// Where a localized page should go in single-screen mode, or null when it
// is already the home page (or not a localized page of the public site).
export function singleScreenRedirect(pathname: string): string | null {
  const [, first, ...rest] = pathname.split("/")
  const locale = routing.locales.find(l => l === first)
  if (!locale) return null
  if (rest.every(segment => segment === "")) return null
  if (INTERNAL_PAGES.has(rest[0])) return null
  return `/${locale}`
}
