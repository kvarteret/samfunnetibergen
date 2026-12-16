import type { Metadata } from "next"

import { buttonVariants } from "@/components/ui/button"
import {
  APP_LINK_BASE,
  appDayLink,
  parseDayLink,
} from "@/features/skiftlista/domain/dayLink"

// A leader's link to free shifts, shared in Slack. Opens the app on the bar's free places
// that day; the app asks the person to log in first if needed. The address has no language, so the
// English is under the Norwegian.

export const metadata: Metadata = {
  title: "Ledige skift",
  robots: { index: false, follow: false },
}

type PageProps = {
  searchParams: Promise<{
    bar?: string | string[]
    dag?: string | string[]
  }>
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

function dayLabel(locale: "nb-NO" | "en-GB", day: string): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`))
}

export default async function DayLinkPage({ searchParams }: PageProps) {
  const search = await searchParams
  const link = parseDayLink(first(search.bar), first(search.dag))
  // A development build or Expo Go uses another address for the app than the store app.
  const base = process.env.SKIFTLISTA_APP_LINK_BASE || APP_LINK_BASE

  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-8 bg-background px-6">
      {link ? (
        <>
          <div className="space-y-2 text-center">
            <h1 className="font-heading text-3xl">
              Ledige skift {dayLabel("nb-NO", link.day)}
            </h1>
            <p className="text-foreground-muted">
              Åpne Kvarteret-appen for å se de ledige plassene og ta en, eller
              spørre om den.
            </p>
            <p className="text-sm text-foreground-muted" lang="en">
              Open shifts on {dayLabel("en-GB", link.day)}. Open the Kvarteret
              app to see the open places and take one, or ask for it.
            </p>
          </div>
          <a
            className={buttonVariants({ size: "lg" })}
            href={appDayLink(link, base)}
          >
            <span>
              Åpne i appen / <span lang="en">Open in the app</span>
            </span>
          </a>
        </>
      ) : (
        <div className="space-y-2 text-center">
          <h1 className="font-heading text-3xl">Lenken virker ikke</h1>
          <p className="text-foreground-muted">
            Be den som sendte den om en ny.
          </p>
          <p className="text-sm text-foreground-muted" lang="en">
            This link doesn’t work. Ask the person who sent it for a new one.
          </p>
        </div>
      )}
      <div className="space-y-2 text-center text-foreground-muted">
        <p>
          Har du ikke appen?{" "}
          <a className="underline underline-offset-4" href="/appen">
            Last den ned
          </a>
        </p>
        <p className="text-sm" lang="en">
          Don’t have the app?{" "}
          <a className="underline underline-offset-4" href="/appen">
            Download it
          </a>
        </p>
      </div>
    </main>
  )
}
