"use client"

import { useTranslations } from "next-intl"
import {
  createContext,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react"
import { Link, useRouter } from "@/i18n/navigation"
import { checkWeek } from "../actions/checkWeek"
import type { ActionResult, BoardWeek } from "../domain/types"

export type ExpectedChange =
  | { placeId: number; volunteerId: number }
  | { remove: number }
  | { state: BoardWeek["state"] }

type SkippedStep = "publicationSkipped" | "placementSkipped"

export type SaveResult =
  | ActionResult
  | { skipped: SkippedStep; version: number | null }

type Attempt = {
  expected?: ExpectedChange
  group: number
  bar: string
  start: string
  version: number
  phase:
    | "saving"
    | "unknown"
    | "checking"
    | "paused"
    | "refresh"
    | "waiting"
    | "done"
  outcome?: "uncertain" | "failed" | SkippedStep | "confirmation"
}

type Operations = {
  blocked: boolean
  saving: boolean
  begin: (
    bar: string,
    expected?: ExpectedChange,
  ) => ((answer: SaveResult, canConfirm: boolean) => void) | null
}

export const OperationsContext = createContext<Operations | null>(null)

function key(group: number, start: string) {
  return `${group}-${start}`
}

// Keyed by session on the page, including its error path. Only the Board
// remounts on Bar/Week changes. No staffing, selections or replay callbacks here.
export function WeekOperations({
  session,
  week,
  groups,
  children,
}: {
  session: string
  week: BoardWeek | null
  groups: number[]
  children: ReactNode
}) {
  const router = useRouter()
  const t = useTranslations("Skiftlista.recovery")
  const live = useRef(new Map<string, Attempt>())
  const [attempts, setAttempts] = useState(live.current)
  const origin = week ? key(week.group_id, week.week_start) : ""
  const active = attempts.get(origin)

  // Object identity fences late completions, including two checks of the same Week.
  const replace = useCallback((previous: Attempt, next: Attempt | null) => {
    const id = key(previous.group, previous.start)
    if (live.current.get(id) !== previous) return false
    const updated = new Map(live.current)
    if (next) updated.set(id, next)
    else updated.delete(id)
    live.current = updated
    setAttempts(updated)
    return true
  }, [])

  function begin(bar: string, expected?: ExpectedChange) {
    if (!week) return null
    const previous = live.current.get(origin)
    if (
      previous &&
      (previous.phase !== "done" || previous.version > week.version)
    )
      return null
    const attempt: Attempt = {
      bar,
      expected,
      group: week.group_id,
      start: week.week_start,
      version: week.version,
      phase: "saving",
    }
    live.current = new Map(live.current).set(origin, attempt)
    setAttempts(live.current)
    return (answer: SaveResult, canConfirm: boolean) => {
      if ("skipped" in answer) {
        replace(attempt, {
          ...attempt,
          phase: "unknown",
          outcome: answer.skipped,
          version: Math.max(attempt.version, answer.version ?? attempt.version),
        })
        return
      }
      if (!answer.ok && answer.code === "confirmation_required") {
        replace(
          attempt,
          canConfirm
            ? null
            : { ...attempt, phase: "unknown", outcome: "confirmation" },
        )
        return
      }
      const unknown =
        !answer.ok &&
        (answer.code === "unavailable" ||
          answer.code === "week_version_missing")
      replace(attempt, {
        ...attempt,
        phase: unknown ? "unknown" : "refresh",
        outcome: answer.ok ? undefined : unknown ? "uncertain" : "failed",
        version:
          answer.ok && answer.version !== null
            ? Math.max(answer.version, attempt.version)
            : attempt.version,
      })
    }
  }

  // A page already loading during a save cannot establish its outcome. First
  // read the exact origin after settlement, then wait for a refreshed Board.
  const refreshing = useRef(new WeakSet<BoardWeek>())
  useEffect(() => {
    if (!active || !week) return
    if (active.phase === "unknown") {
      const checking: Attempt = { ...active, phase: "checking" }
      if (!replace(active, checking)) return
      void checkWeek(session, active.group, active.start)
        .catch(() => null)
        .then(version => {
          replace(
            checking,
            version === null || version < active.version
              ? { ...checking, phase: "paused" }
              : { ...checking, version, phase: "refresh" },
          )
        })
    } else if (active.phase === "refresh") {
      if (!replace(active, { ...active, phase: "waiting" })) return
      refreshing.current.add(week)
      router.refresh()
    } else if (
      active.phase === "waiting" &&
      !refreshing.current.has(week) &&
      week.version >= active.version
    ) {
      replace(active, { ...active, phase: "done", version: week.version })
    }
  }, [active, week, router, session, replace])

  function resultText(snapshot: BoardWeek, attempt: Attempt) {
    if (attempt.outcome === "failed") return t("failed")
    const expected = attempt.expected
    if (!expected) return t("checked")
    if ("state" in expected)
      return snapshot.state === "published" ? t("published") : t("draft")
    const placements = snapshot.shifts.flatMap(s =>
      s.places.flatMap(p => p.placements),
    )
    if ("remove" in expected)
      return placements.some(p => p.placement_id === expected.remove)
        ? t("stillPresent")
        : t("removed")
    const current = placements.find(
      p =>
        p.place_id === expected.placeId &&
        p.volunteer_id === expected.volunteerId,
    )
    return current ? t("placed", { name: current.name }) : t("different")
  }

  const blocked =
    !!active &&
    (active.phase !== "done" || active.version > (week?.version ?? 0))
  return (
    <OperationsContext.Provider
      value={{ blocked, begin, saving: active?.phase === "saving" }}
    >
      <div className="flex w-full flex-col gap-10 pb-12">
        {week &&
          Array.from(attempts, ([id, attempt]) => {
            if (!groups.includes(attempt.group)) return null
            if (id !== origin) {
              if (!attempt.outcome || attempt.phase === "done") return null
              return (
                <p key={id} role="status">
                  {t(
                    attempt.outcome === "failed" ||
                      attempt.outcome === "uncertain"
                      ? "away"
                      : attempt.outcome,
                  )}{" "}
                  <Link
                    className="underline"
                    href={`/skiftlista?bar=${attempt.group}&uke=${attempt.start}`}
                  >
                    {attempt.bar} · {attempt.start}
                  </Link>
                </p>
              )
            }
            const retry =
              blocked && ["waiting", "paused", "done"].includes(attempt.phase)
            if (!attempt.outcome && !retry) return null
            return (
              <p key={id} role="status">
                {attempt.outcome === "placementSkipped" &&
                  `${t("placementSkipped")} `}
                {blocked ? t("checking") : resultText(week, attempt)}{" "}
                {retry && (
                  <button
                    type="button"
                    className="underline"
                    onClick={() =>
                      replace(attempt, { ...attempt, phase: "unknown" })
                    }
                  >
                    {t("retry")}
                  </button>
                )}
              </p>
            )
          })}
        {children}
      </div>
    </OperationsContext.Provider>
  )
}
