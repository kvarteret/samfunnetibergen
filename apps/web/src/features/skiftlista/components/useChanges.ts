import { useTranslations } from "next-intl"
import {
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
} from "react"
import { useRouter } from "@/i18n/navigation"
import {
  acceptSuggestions,
  approveSimultaneousWork,
  movePlacement,
  placeVolunteer,
  setWeekState,
} from "../actions/board"
import { findPlace, hasEnded, osloDay, osloTime } from "../domain/board"
import {
  type Choice,
  confirmationTarget,
  placementAsk,
} from "../domain/selection"
import {
  type ActionResult,
  type ApprovalTarget,
  approvalTargetSchema,
  type BoardPlace,
  type BoardShift,
  type BoardWeek,
  type PoolMember,
  type Suggestion,
} from "../domain/types"
import type { useSelection } from "./useSelection"
import {
  type ExpectedChange,
  OperationsContext,
  type SaveProgress,
  type SaveResult,
} from "./WeekOperations"

type Failure = {
  code: string
  data: Record<string, unknown>
}

// A refusal a leader may confirm, as Personal sends it in confirmation_required.
export type Reason = { code: string; data: Record<string, unknown> }

type Confirm = {
  choice: Choice | null
  target: string | null
  placeId: number
  volunteerId?: number
  name: string
  // The other one in a swap: the reasons can be about either.
  swapWith?: string
  reasons: Reason[]
  confirm: () => void
}

export function useChanges(
  week: BoardWeek,
  groupName: string,
  members: ReadonlyMap<number, PoolMember>,
  selection: ReturnType<typeof useSelection>,
  phone: boolean,
  placeLabel: (shift: BoardShift, place: BoardPlace) => string,
) {
  const t = useTranslations("Skiftlista")
  const router = useRouter()
  const { choice, moving, cancel, remember, trackPlacement, forget } = selection
  const [failure, setFailure] = useState<Failure | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  if (
    confirm &&
    (confirm.choice !== choice ||
      !confirm.target ||
      confirm.target !==
        confirmationTarget(week, members, confirm.placeId, confirm.volunteerId))
  )
    setConfirm(null)
  // The person whose qualifications are being changed.
  const [qualifying, setQualifying] = useState<number | null>(null)
  // The placement whose arrive and leave times are being set.
  const [timing, setTiming] = useState<number | null>(null)
  const [saving, startTransition] = useTransition()
  const operations = useContext(OperationsContext)
  if (failure && operations?.published) setFailure(null)
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const pending = saving || !!operations?.blocked
  const publication = operations?.publication
  function run(
    action: (version: number) => Promise<SaveResult>,
    // When Personal asks the leader to confirm: who, and how to place them anyway.
    confirmAs?: Omit<Confirm, "reasons">,
    {
      keepSelected,
      expected,
      scope,
    }: {
      keepSelected?: boolean
      expected?: ExpectedChange
      scope?: "person" | "week"
    } = {},
  ) {
    const finish = operations?.begin(groupName, expected, scope)
    if (finish === null) return
    setFailure(null)
    startTransition(async () => {
      let answer: SaveResult
      try {
        answer = await action(week.version)
      } catch {
        answer = { ok: false, code: "unavailable", data: {} }
      }
      finish?.(answer, mounted.current && !!confirmAs)
      if (!mounted.current || "skipped" in answer) return
      if (!answer.ok && answer.code === "unavailable" && finish) {
        setQualifying(null)
        return
      }
      if (answer.ok) {
        if (!keepSelected) {
          cancel()
          setTiming(null)
        }
      } else if (answer.code === "confirmation_required" && confirmAs) {
        setConfirm({
          ...confirmAs,
          reasons: (answer.data.reasons as Reason[] | undefined) ?? [],
        })
        return
      } else {
        setFailure({ code: answer.code, data: answer.data })
      }
      if (!finish) router.refresh()
    })
  }

  function runPerson(
    action: () => Promise<ActionResult>,
    keepSelected = false,
  ) {
    run(action, undefined, { scope: "person", keepSelected })
  }

  // Personal doesn't refuse a finished shift, so a page left open checks again here.
  function changePlaces(
    shift: BoardShift,
    action: (version: number) => Promise<ActionResult>,
  ) {
    run(async version =>
      hasEnded(shift, Date.now())
        ? { ok: false, code: "shift_ended", data: {} }
        : action(version),
    )
  }

  function approvalTarget(
    shift: BoardShift,
    place: BoardPlace,
  ): ApprovalTarget {
    return {
      group_id: week.group_id,
      group_name: groupName,
      version: week.version,
      shift_id: shift.shift_id,
      starts_at: shift.starts_at,
      ends_at: shift.ends_at,
      place_id: place.place_id,
      position: place.position,
      place_kind: place.place_kind,
    }
  }

  function confirmTarget(name: string, target: ApprovalTarget) {
    const time = (instant: string) => `${osloDay(instant)} ${osloTime(instant)}`
    return window.confirm(
      t("pool.approveAbsence", {
        name,
        bar: target.group_name,
        start: time(target.starts_at),
        end: time(target.ends_at),
        kind: t(`kinds.${target.place_kind}`),
        position: target.position,
        place: target.place_id,
      }),
    )
  }

  function approveElsewhere(member: PoolMember) {
    const input = window.prompt(t("pool.target", { name: member.name }))
    if (input === null) return
    let value: unknown
    try {
      value = JSON.parse(input)
    } catch {
      value = null
    }
    const parsed = approvalTargetSchema.safeParse(value)
    if (!parsed.success || parsed.data.group_id === week.group_id) {
      setFailure({ code: "invalid_input", data: {} })
      return
    }
    const target = parsed.data
    if (confirmTarget(member.name, target)) {
      runPerson(() =>
        approveSimultaneousWork(week.group_id, target, member.volunteer_id),
      )
    }
  }

  function placeOn(
    placeId: number,
    volunteerId: number,
    override = false,
    helperName = "",
    initialChoice = choice,
  ) {
    const member = members.get(volunteerId)
    const name = member?.name ?? helperName
    const found = findPlace(week, placeId)
    if (!found) return
    const { shift, place } = found
    const { fromAsk, askRevision, stale, observed } = placementAsk(
      initialChoice,
      shift,
      volunteerId,
    )
    if (stale) {
      forget(choice, volunteerId)
      setFailure({ code: "wish_changed", data: {} })
      return
    }
    if (
      member &&
      week.state === "published" &&
      shift.previous_wishes?.includes(volunteerId) &&
      !override &&
      !window.confirm(t("pool.confirmHistory", { name }))
    )
      return
    // An Ask can arrive between clicks. Keep it if the save fails and the
    // Planner retries from the same selection.
    if (!override && choice !== observed) remember(observed)
    const save = async (version: number) => {
      const result = await placeVolunteer({
        placeId,
        volunteerId,
        override,
        ...(fromAsk && { fromAsk: true, askRevision }),
        version,
      })
      if (mounted.current && !result.ok && result.code === "wish_changed")
        forget(observed, volunteerId)
      return result
    }
    run(
      async version => {
        const attempt = trackPlacement(observed, placeId, volunteerId)
        try {
          const answer = await save(version)
          if (
            !mounted.current ||
            !attempt.current() ||
            answer.ok ||
            answer.code !== "absence_approval_required"
          )
            return answer
          const target = approvalTarget(shift, place)
          if (!confirmTarget(name, target)) return answer
          const approved = await approveSimultaneousWork(
            week.group_id,
            target,
            volunteerId,
          )
          if (!approved.ok) return approved
          if (!mounted.current || !attempt.current())
            return { skipped: "placementSkipped", version: approved.version }
          return save(version)
        } finally {
          attempt.finish()
        }
      },
      {
        name,
        choice: observed,
        placeId,
        volunteerId,
        target: confirmationTarget(week, members, placeId, volunteerId),
        confirm: () =>
          placeOn(placeId, volunteerId, true, helperName, observed),
      },
      { expected: { placeId, volunteerId } },
    )
  }

  function moveTo(placeId: number, swapWith?: string, override = false) {
    if (!moving) return
    if (phone && !override) {
      const found = findPlace(week, placeId)
      if (
        !found ||
        !window.confirm(
          [placeLabel(found.shift, found.place), swapWith]
            .filter(Boolean)
            .join(" · "),
        )
      )
        return
    }
    const current = moving
    run(
      version =>
        movePlacement({
          placementId: current.placement_id,
          placeId,
          exchange: swapWith !== undefined,
          override,
          version,
        }),
      {
        name: current.name,
        swapWith,
        choice,
        placeId,
        target: confirmationTarget(week, members, placeId),
        confirm: () => moveTo(placeId, swapWith, true),
      },
    )
  }

  function saveSuggestions(
    suggestions: Suggestion[],
    andPublish: boolean,
    onStart: () => void,
  ) {
    run(
      async version => {
        if (
          week.state === "published" &&
          suggestions.some(s => !s.ask_revision)
        )
          return {
            ok: false as const,
            code: "wish_changed",
            data: {},
            placed: 0,
          }
        onStart()
        const placed = await acceptSuggestions({
          pairs: suggestions.map(s => ({
            placeId: s.place_id,
            volunteerId: s.volunteer_id,
            ...(s.ask_revision && { askRevision: s.ask_revision }),
          })),
          version,
        })
        const progress: SaveProgress = {
          placed: placed.placed,
          total: suggestions.length,
          lastVersion: placed.ok
            ? (placed.version ?? version)
            : (placed.lastVersion ?? version),
          publication: andPublish && placed.placed === suggestions.length,
        }

        if (!placed.ok) return { ...placed, progress }
        if (placed.version === null)
          return { ok: false, code: "week_version_missing", data: {}, progress }
        if (!andPublish) return placed
        if (!mounted.current)
          return {
            skipped: "publicationSkipped",
            version: placed.version,
            progress,
          }
        return finishPublication(progress, placed.version)
      },
      undefined,
      andPublish ? { expected: { state: "published" } } : {},
    )
  }

  async function finishPublication(
    progress: SaveProgress,
    version: number,
  ): Promise<SaveResult> {
    try {
      const answer = await publish(version)
      return answer.ok && answer.version !== null
        ? answer
        : { ...answer, progress }
    } catch {
      return { ok: false, code: "unavailable", data: {}, progress }
    }
  }

  function withdrawWeek() {
    run(
      version =>
        setWeekState({
          groupId: week.group_id,
          week: week.week_start,
          publish: false,
          version,
        }),
      undefined,
      { expected: { state: "draft" } },
    )
  }

  function publishWeek() {
    run(
      version =>
        publication
          ? finishPublication({ ...publication, lastVersion: version }, version)
          : publish(version),
      undefined,
      {
        expected: { state: "published" },
      },
    )
  }

  function publish(version: number) {
    return setWeekState({
      groupId: week.group_id,
      week: week.week_start,
      publish: true,
      version,
    })
  }

  return {
    failure,
    setFailure,
    confirm,
    setConfirm,
    qualifying,
    setQualifying,
    timing,
    setTiming,
    saving: saving || !!operations?.saving,
    pending,
    publication,
    run,
    runPerson,
    changePlaces,
    approvalTarget,
    approveElsewhere,
    placeOn,
    moveTo,
    saveSuggestions,
    publishWeek,
    withdrawWeek,
  }
}
