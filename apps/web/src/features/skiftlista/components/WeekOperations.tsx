"use client"

import { useTranslations } from "next-intl"
import {
  createContext,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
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

export type SaveProgress = {
  placed: number
  total: number
  lastVersion: number
  // Only a completed acceptance with publication intent can be retried.
  publication: boolean
}

export type SaveResult = (
  | ActionResult
  | { skipped: SkippedStep; version: number | null }
) & { progress?: SaveProgress }

type Attempt = {
  // A manual edit has its own outcome but cannot retire an unpublished batch.
  publication?: SaveProgress
  progress?: SaveProgress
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
  outcome?: "published" | "uncertain" | "failed" | SkippedStep | "confirmation"
}

type Operations = {
  published?: boolean
  publication?: SaveProgress
  blocked: boolean
  saving: boolean
  begin: (
    bar: string,
    expected?: ExpectedChange,
    scope?: "person" | "week",
  ) => ((answer: SaveResult, canConfirm: boolean) => void) | null
}

export const OperationsContext = createContext<Operations | null>(null)

function blocksWrite(attempt: Attempt | undefined, version: number) {
  return !!attempt && (attempt.phase !== "done" || attempt.version > version)
}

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

  function begin(
    bar: string,
    expected?: ExpectedChange,
    scope: "person" | "week" = "week",
  ) {
    if (!week) return null
    const previous = live.current.get(origin)
    if (blocksWrite(previous, week.version)) return null
    const attempt: Attempt = {
      publication: week.state === "draft" ? previous?.publication : undefined,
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
      const settled = {
        ...attempt,
        progress: answer.progress,
        publication: answer.progress?.publication
          ? answer.progress
          : attempt.publication,
        version: Math.max(attempt.version, answer.progress?.lastVersion ?? 0),
      }
      if ("skipped" in answer) {
        replace(attempt, {
          ...settled,
          phase: "unknown",
          outcome: answer.skipped,
          version: Math.max(settled.version, answer.version ?? settled.version),
        })
        return
      }
      // A conflict can rule out older reads. Only a refreshed Week supplies
      // the version for the next write.
      if (!answer.ok && answer.code === "week_changed") {
        const version = answer.data.version
        if (typeof version === "number" && Number.isSafeInteger(version))
          settled.version = Math.max(settled.version, version)
      }
      if (!answer.ok && answer.code === "confirmation_required") {
        if (!canConfirm) {
          replace(attempt, {
            ...settled,
            phase: "unknown",
            outcome: "confirmation",
          })
        } else if (previous && attempt.publication) {
          // A refusal wrote nothing. Restore recovery without reviving an older draft.
          replace(attempt, {
            ...previous,
            version: Math.max(
              attempt.version,
              displayed.current.get(origin) ?? 0,
            ),
          })
        } else {
          replace(attempt, null)
        }
        return
      }
      // Per-person edits have no Week version. For staffing, a missing
      // ETag requires a new read beyond the last confirmed write.
      const missingVersion = answer.ok
        ? scope === "week" && answer.version === null
        : answer.code === "week_version_missing"
      if (missingVersion) settled.version += 1
      const unknown =
        missingVersion || (!answer.ok && answer.code === "unavailable")
      replace(attempt, {
        ...settled,
        phase: unknown ? "unknown" : "refresh",
        outcome: unknown ? "uncertain" : answer.ok ? undefined : "failed",
        version:
          answer.ok && answer.version !== null
            ? Math.max(answer.version, settled.version)
            : settled.version,
      })
    }
  }

  // An intermediate page rules out older versions but cannot confirm a write.
  // Keep this evidence outside the attempt so pending replies retain their identity.
  const displayed = useRef(new Map<string, number>())
  const beforeRefresh = useRef(new WeakSet<BoardWeek>())
  useLayoutEffect(() => {
    if (!week || !active) return
    if (week.version > (displayed.current.get(origin) ?? -1))
      displayed.current.set(origin, week.version)
    if (active.phase !== "waiting" && active.phase !== "done")
      beforeRefresh.current.add(week)
  }, [active, origin, week])

  useEffect(() => {
    if (!active || !week) return
    if (active.phase === "done" && week.version >= active.version) {
      if (active.publication && week.state === "published") {
        replace(active, {
          ...active,
          publication: undefined,
          progress: undefined,
          version: week.version,
          outcome: "published",
        })
      } else if (week.version > active.version) {
        // Remember newer drafts across navigation without treating them as reviewed.
        replace(active, { ...active, version: week.version })
      }
    } else if (active.phase === "unknown") {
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
      router.refresh()
    } else if (
      active.phase === "waiting" &&
      !beforeRefresh.current.has(week) &&
      week.version >=
        Math.max(active.version, displayed.current.get(origin) ?? 0)
    ) {
      replace(active, { ...active, phase: "done", version: week.version })
    }
  }, [active, origin, week, router, session, replace])

  function resultText(snapshot: BoardWeek, attempt: Attempt) {
    if (attempt.progress?.publication || attempt.outcome === "published")
      return snapshot.state === "published" ? t("published") : t("draft")
    if (attempt.progress) return t("remainder")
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

  const blocked = blocksWrite(active, week?.version ?? 0)
  return (
    <OperationsContext.Provider
      value={{
        blocked,
        begin,
        publication:
          !blocked && week?.state === "draft" ? active?.publication : undefined,
        published:
          active?.outcome === "published" && week?.state === "published",
        saving: active?.phase === "saving",
      }}
    >
      <div className="flex w-full flex-col gap-10 pb-12">
        {week &&
          Array.from(attempts, ([id, attempt]) => {
            if (!groups.includes(attempt.group)) return null
            const count =
              attempt.progress &&
              t("saved", {
                count: attempt.progress.placed,
                total: attempt.progress.total,
              })
            if (id !== origin) {
              if (!attempt.outcome || attempt.phase === "done") return null
              return (
                <p key={id} role="status">
                  {count}{" "}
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
                {count} {blocked ? t("checking") : resultText(week, attempt)}{" "}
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
