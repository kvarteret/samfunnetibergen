import type { Metadata } from "next"
import { cookies } from "next/headers"
import { getTranslations } from "next-intl/server"
import { Board } from "@/features/skiftlista/components/Board"
import { ShiftNumbers } from "@/features/skiftlista/components/ShiftNumbers"
import { SkiftlistaNotice } from "@/features/skiftlista/components/SkiftlistaNotice"
import { WeekHeader } from "@/features/skiftlista/components/WeekHeader"
import { WeekOperations } from "@/features/skiftlista/components/WeekOperations"
import { parseWeek, summarize } from "@/features/skiftlista/domain/board"
import { parseDayLink } from "@/features/skiftlista/domain/dayLink"
import { loadBoard } from "@/features/skiftlista/server/board"
import { boardSessionKey } from "@/features/skiftlista/server/personal"
import { activateRequestLocale, resolvePageLocale } from "@/lib/app-locale"
import { getOsloDateString } from "@/lib/sanity/fetch/shared"

// The board is per leader and checked against Personal on every request.
export const dynamic = "force-dynamic"

type PageProps = {
  params: Promise<{ locale: string }>
  searchParams: Promise<{
    bar?: string | string[]
    dag?: string | string[]
    uke?: string | string[]
    forslag?: string | string[]
  }>
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const locale = await resolvePageLocale(params)
  const t = await getTranslations({ locale, namespace: "Skiftlista" })
  return {
    title: t("metaTitle"),
    robots: { index: false, follow: false, nocache: true },
  }
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

export default async function SkiftlistaPage({
  params,
  searchParams,
}: PageProps) {
  const locale = await resolvePageLocale(params)
  activateRequestLocale(locale)
  const search = await searchParams
  const today = getOsloDateString()
  const groupId = Number(first(search.bar))
  const link = parseDayLink(first(search.bar), first(search.dag))
  const lastUsed = Number((await cookies()).get("skiftlista_bar")?.value)
  const load = await loadBoard({
    groupId: Number.isInteger(groupId) && groupId > 0 ? groupId : null,
    lastUsed: Number.isInteger(lastUsed) && lastUsed > 0 ? lastUsed : null,
    week: parseWeek(link?.day ?? search.uke, today),
  })

  const sessionKey = await boardSessionKey()
  if (load.status !== "ready")
    return (
      <WeekOperations
        key={sessionKey}
        session={sessionKey}
        week={null}
        groups={[]}
      >
        <SkiftlistaNotice kind={load.status} />
      </WeekOperations>
    )
  const summary = summarize(load.week, load.pool)
  return (
    <WeekOperations
      key={sessionKey}
      session={sessionKey}
      week={load.week}
      groups={load.groups.map(g => g.group_id)}
    >
      <WeekHeader
        answered={summary.answered}
        group={load.group}
        groups={load.groups}
        ownPeople={summary.ownPeople}
        week={load.week}
      />
      <Board
        groupName={load.group.name}
        // Another week or bar starts afresh: a place or person chosen here must not follow along.
        key={`${sessionKey}-${load.week.group_id}-${load.week.week_start}`}
        requestedDay={
          link?.groupId === load.week.group_id ? link.day : undefined
        }
        explicitWeek={!!search.uke || !!search.dag || !!search.forslag}
        pool={load.pool}
        suggestionRequest={load.suggestionRequest}
        now={Date.now()}
        initiallyShown={first(search.forslag) === "1"}
        rememberBar={lastUsed !== load.week.group_id}
        today={today}
        week={load.week}
      />
      <ShiftNumbers
        key={`numbers-${sessionKey}-${load.week.group_id}`}
        group={load.week.group_id}
      />
    </WeekOperations>
  )
}
