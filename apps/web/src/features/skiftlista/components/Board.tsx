"use client"

import { ArrowLeftRight, Clock, GraduationCap, X } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import {
  Fragment,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { selectionControlVariants } from "@/components/ui/selection-control"
import { Tag } from "@/components/ui/tag"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup } from "@/components/ui/toggle-group"
import { usePathname, useRouter } from "@/i18n/navigation"
import { cn } from "@/lib/utils"
import {
  acceptSuggestions,
  addSkjenkerPlace,
  approveSimultaneousWork,
  copyPreviousWeek,
  movePlacement,
  placeVolunteer,
  removePlace,
  removePlacement,
  removeQualification,
  setPlacementTimes,
  setQualification,
  setTakesTrainees,
  setVolunteerWeek,
  setWeekState,
} from "../actions/board"
import {
  addDays,
  type BoardFocus,
  buildGrid,
  dayAnswer,
  daysElsewhere,
  filterPool,
  hasEnded,
  isFree,
  isoWeekNumber,
  mergeCourseWarnings,
  needsTrainingShift,
  osloDay,
  osloTime,
  otherWantDays,
  type PoolFilter,
  placeFit,
  placementHas,
  placeSlots,
  rankByDay,
  rankPool,
  refreshSelection,
  type SelectedPlace,
  shiftHas,
  shiftStatus,
  summarize,
  timeOnShift,
  trainingHasNoEffect,
  trainingRoles,
  uncoveredTimes,
  WEEK_NOTE_MAX_LENGTH,
  warningCounts,
} from "../domain/board"
import { dayGrid, nextScheduledDay } from "../domain/phone"
import {
  type ActionResult,
  type ApprovalTarget,
  approvalTargetSchema,
  type BoardPlace,
  type BoardShift,
  type BoardWeek,
  codeBodySchema,
  type PoolMember,
  type ShiftWarning,
  type Suggestion,
} from "../domain/types"
import { weekSheet } from "../domain/weekSheet"
import { xlsx } from "../domain/xlsx"
import { DayLinkButton } from "./DayLinkButton"
import { HelperSearch } from "./HelperSearch"
import { PhoneDays, usePhone } from "./PhoneDays"
import { PlacementTimes } from "./PlacementTimes"
import { ReportProblem } from "./ReportProblem"
import { SkjenkerCount } from "./SkjenkerCount"
import {
  type ExpectedChange,
  OperationsContext,
  type SaveResult,
} from "./WeekOperations"

type Failure = {
  code: string
  data: Record<string, unknown>
}

// A refusal a leader may confirm, as Personal sends it in confirmation_required.
type Reason = { code: string; data: Record<string, unknown> }

type Confirm = {
  name: string
  // The other one in a swap: the reasons can be about either.
  swapWith?: string
  reasons: Reason[]
  confirm: () => void
}

const card = "rounded-base border-2 border-border bg-card shadow-shadow"
// The design system has no yellow tag; warnings use the orange secondary
// colour so they read differently from the red problems.
const warningTag = "border-secondary bg-secondary text-secondary-foreground"

// What a clicked counter points out: the person, the shift's own warning or the free place.
const pointedOutFrame = "ring-2 ring-foreground ring-offset-2"

/** Hours this week, to the nearest half. */
function hoursOf(member: PoolMember): number {
  return Math.round(member.minutes_this_week / 30) / 2
}

function daysUntil(day: string, today: string): number {
  const ms = Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)
  return Math.max(0, Math.round(ms / 86400000))
}

export function Board({
  groupName,
  week,
  pool,
  suggestionRequest,
  initiallyShown,
  rememberBar,
  now,
  today,
  requestedDay,
  explicitWeek,
}: {
  groupName: string
  requestedDay?: string
  explicitWeek: boolean
  week: BoardWeek
  pool: PoolMember[]
  suggestionRequest: Promise<Suggestion[] | null>
  initiallyShown: boolean
  rememberBar: boolean
  // When the page was made, in milliseconds.
  now: number
  today: string
}) {
  const t = useTranslations("Skiftlista")
  const locale = useLocale()
  const router = useRouter()
  const pathname = usePathname()
  const [shown, showSuggestions] = useState(initiallyShown)
  const [retrying, startRetry] = useTransition()
  const retryStarted = useRef(false)
  useEffect(() => {
    if (!retrying) retryStarted.current = false
  }, [retrying])

  function retrySuggestions() {
    if (retryStarted.current) return
    retryStarted.current = true
    startRetry(() => router.refresh())
  }

  const [proposal, setProposal] = useState<{
    request: typeof suggestionRequest
    data: Suggestion[] | null
  } | null>(null)

  // A refresh replaces the request even if only Wishes changed. Never show
  // the previous result during the render before the new effect runs.
  useEffect(() => {
    let active = true
    function finish(data: Suggestion[] | null) {
      if (active) setProposal({ request: suggestionRequest, data })
    }
    suggestionRequest.then(finish, () => finish(null))
    return () => {
      active = false
    }
  }, [suggestionRequest])
  const result =
    proposal?.request === suggestionRequest ? proposal.data : undefined
  const hints = result ?? []
  // Refresh the visible Place without replacing evidence from the first click.
  const [selection, select] = useState<
    | (SelectedPlace & {
        asks: Map<number, string | undefined>
      })
    | null
  >(null)
  function setSelected(target: SelectedPlace | null) {
    select(
      target && {
        ...target,
        asks: new Map(
          target.shift.requested_by.map(id => [
            id,
            target.shift.ask_revisions?.[id],
          ]),
        ),
      },
    )
  }
  const selected = selection && refreshSelection(week.shifts, selection)
  if (selection && selected !== selection)
    select(selected && { ...selected, asks: selection.asks })
  const [choice, setChosen] = useState<{
    volunteerId: number
    asks: Map<number, string | undefined>
  } | null>(null)
  const chosen = choice?.volunteerId ?? null
  const [failure, setFailure] = useState<Failure | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  // The person whose qualifications are being changed.
  const [qualifying, setQualifying] = useState<number | null>(null)
  // Someone being moved to another place.
  const [moving, setMoving] = useState<{
    placementId: number
    name: string
  } | null>(null)
  // The placement whose arrive and leave times are being set.
  const [timing, setTiming] = useState<number | null>(null)
  const [filters, setFilters] = useState<PoolFilter[]>([])
  const [focus, setFocus] = useState<BoardFocus | null>(null)
  const [search, setSearch] = useState("")
  const [saving, startTransition] = useTransition()
  const operations = useContext(OperationsContext)
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const pending = saving || !!operations?.blocked
  const [reportOpen, setReportOpen] = useState(false)
  // Publishing a draft week with free places asks about the suggestions first.
  const [publishAsk, setPublishAsk] = useState<string | null>(null)
  // A day picked in the header: the pool is sorted by the answers for that day.
  const [day, setDay] = useState<string | null>(null)
  const poolRef = useRef<HTMLElement>(null)
  const poolHeight = useFitToScreen(poolRef)

  // The board opens on this bar next time, unless the leader has their own.
  useEffect(() => {
    if (!rememberBar) return
    void fetch("/api/skiftlista/bar", {
      method: "POST",
      headers: { "X-Skiftlista-Bar": String(week.group_id) },
    }).catch(() => {
      // A failed preference save must not interrupt planning.
    })
  }, [rememberBar, week.group_id])

  function downloadSheet() {
    const weekday = new Intl.DateTimeFormat(locale, {
      weekday: "long",
      timeZone: "UTC",
    })
    const sheet = weekSheet(week, pool, {
      week: t("sheet.week"),
      weekday: day => {
        const name = weekday.format(new Date(`${day}T00:00:00Z`))
        return name.charAt(0).toUpperCase() + name.slice(1)
      },
      absent: t("sheet.absent"),
      trial: t("sheet.trial"),
      training: t("sheet.training"),
      cancelled: t("sheet.cancelled"),
    })
    const blob = new Blob([xlsx(sheet)], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `skiftlista-uke-${isoWeekNumber(week.week_start)}.xlsx`
    link.click()
    URL.revokeObjectURL(url)
  }

  const phone = usePhone()
  const [planning, setPlanning] = useState(false)
  const [more, setMore] = useState(false)
  const compact = phone && !planning
  // Both bulk actions require the complete Week proposal, even when the
  // page was opened with forslag=1 or the Planner returns to the day view.
  const reviewing = shown && !compact
  // Wishes can change without advancing the staffing version. Keep the
  // ordered review through loading, but never transfer it to changed input.
  const reviewKey =
    result &&
    JSON.stringify([
      week.group_id,
      week.week_start,
      week.version,
      result.map(s => [
        s.shift_id,
        s.place_id,
        s.volunteer_id,
        s.answer,
        s.role,
        s.shifts_so_far,
        s.ask_revision,
      ]),
    ])
  const [reviewed, setReviewed] = useState<string | null>(null)
  if (!reviewing && reviewed !== null) setReviewed(null)
  if (reviewing && reviewKey && reviewKey !== reviewed) {
    if (reviewed !== null) showSuggestions(false)
    else setReviewed(reviewKey)
  }
  const suggestions =
    reviewing && reviewed === reviewKey ? (result ?? null) : null
  function reviewWeek() {
    if (compact) {
      setPlanning(true)
      setSelected(null)
      setChosen(null)
      setMoving(null)
      setTiming(null)
    }
    showSuggestions(true)
  }
  const [picked, pick] = useState(requestedDay)
  const [previousDay, setPreviousDay] = useState(requestedDay)
  if (previousDay !== requestedDay) {
    setPreviousDay(requestedDay)
    if (requestedDay !== picked) {
      pick(requestedDay)
      setSelected(null)
      setMoving(null)
      setChosen(null)
    }
  }
  const next = useMemo(
    () => nextScheduledDay(week.shifts, explicitWeek ? week.week_start : today),
    [week, explicitWeek, today],
  )
  const current = picked ?? next ?? (explicitWeek ? week.week_start : today)
  const whole = useMemo(() => buildGrid(week), [week])
  const grid = compact ? dayGrid(whole, current) : whole
  const top = useRef<HTMLDivElement>(null)
  const selectedId = selected?.place.place_id
  useEffect(() => {
    if (compact && (selectedId !== undefined || failure))
      top.current?.scrollIntoView?.({ block: "start" })
  }, [compact, selectedId, failure])

  function chooseDate(date: string) {
    pick(date)
    setSelected(null)
    setTiming(null)
    setFailure(null)
    const url = new URL(window.location.href)
    url.searchParams.set("bar", String(week.group_id))
    url.searchParams.set("dag", date)
    window.history.replaceState(null, "", url)
  }
  const summary = useMemo(() => summarize(week, pool), [week, pool])
  const names = useMemo(
    () => new Map(pool.map(m => [m.volunteer_id, m.name])),
    [pool],
  )
  const members = useMemo(
    () => new Map(pool.map(m => [m.volunteer_id, m])),
    [pool],
  )
  const chosenMember = chosen === null ? undefined : members.get(chosen)
  const qualifyingMember =
    qualifying === null ? undefined : members.get(qualifying)
  const suggestedFor = useMemo(
    () => new Map((suggestions ?? []).map(s => [s.place_id, s])),
    [suggestions],
  )
  const dayShiftIds = day
    ? week.shifts
        .filter(s => !s.cancelled && osloDay(s.starts_at) === day)
        .map(s => s.shift_id)
    : []
  const filteredPool = filterPool(pool, filters, search, week.group_id)
  // Who asks for the chosen shift, or for a shift on the chosen day.
  const asking = new Set(
    selected
      ? selected.shift.requested_by
      : week.shifts
          .filter(s => dayShiftIds.includes(s.shift_id))
          .flatMap(s => s.requested_by),
  )
  const weekShiftIds = week.shifts
    .filter(s => !s.cancelled)
    .map(s => s.shift_id)
  // The engine's choice for the chosen place.
  const suggestedHere = selected
    ? (hints.find(h => h.place_id === selected.place.place_id)?.volunteer_id ??
      null)
    : null
  // Who is already on the chosen shift, and who of them reported absence.
  const onSelected = selected
    ? selected.shift.places.flatMap(place => place.placements)
    : []
  const onSelectedIds = onSelected.map(p => p.volunteer_id)
  const absentOnSelected = onSelected
    .filter(p => p.absent)
    .map(p => p.volunteer_id)
  // The shifts the pool is answering for: the chosen place's, or the day's.
  const contextShiftIds = selected
    ? [selected.shift.shift_id]
    : day
      ? dayShiftIds
      : []
  const visiblePool =
    day && !selected
      ? rankByDay(filteredPool, dayShiftIds, week.group_id, weekShiftIds)
      : rankPool(
          filteredPool,
          selected
            ? {
                shiftId: selected.shift.shift_id,
                kind: selected.place.place_kind,
                trainedOnShift: selected.shift.places.flatMap(place =>
                  place.placements
                    .filter(p => !p.absent)
                    .flatMap(p => members.get(p.volunteer_id)?.trains ?? []),
                ),
                suggested: suggestedHere,
                requested: selected.shift.requested_by,
                weekShiftIds,
                onShift: onSelectedIds,
              }
            : null,
          week.group_id,
        )
  const weekdayLabel = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    timeZone: "UTC",
  })
  const dayLabel = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  })

  function warningText(warning: ShiftWarning, shift: BoardShift): string {
    if (warning.code === "shift_uncovered") {
      const text = t("warnings.shift_uncovered", {
        reason: String(warning.data.reason),
      })
      const times = uncoveredTimes(warning, shift)
      return times ? `${text} ${times.from}–${times.to}` : text
    }
    const cause = codeBodySchema.safeParse(warning.data.refusal)
    if (warning.code === "no_longer_allowed" && cause.success) {
      return `${t("warnings.no_longer_allowed")}: ${reasonText(cause.data)}`
    }
    return t.has(`warnings.${warning.code}`)
      ? t(`warnings.${warning.code}`, warning.data as Record<string, string>)
      : t("warnings.unknown")
  }

  function run(
    action: () => Promise<SaveResult>,
    // When Personal asks the leader to confirm: who, and how to place them anyway.
    confirmAs?: Omit<Confirm, "reasons">,
    {
      keepSelected,
      expected,
    }: { keepSelected?: boolean; expected?: ExpectedChange } = {},
  ) {
    const finish = operations?.begin(groupName, expected)
    if (finish === null) return
    setFailure(null)
    startTransition(async () => {
      let answer: SaveResult
      try {
        answer = await action()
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
          setSelected(null)
          setChosen(null)
          setMoving(null)
          setTiming(null)
        }
      } else if (answer.code === "confirmation_required" && confirmAs) {
        setConfirm({
          ...confirmAs,
          reasons: (answer.data.reasons as Reason[] | undefined) ?? [],
        })
        return
      } else {
        if (answer.code === "wish_changed") setChosen(null)
        setFailure({ code: answer.code, data: answer.data })
      }
      if (!finish) router.refresh()
    })
  }

  // Personal doesn't refuse a finished shift, so a page left open checks again here.
  function changePlaces(
    shift: BoardShift,
    action: () => Promise<ActionResult>,
  ) {
    run(async () =>
      hasEnded(shift, Date.now())
        ? { ok: false, code: "shift_ended", data: {} }
        : action(),
    )
  }

  function shiftName(shift: BoardShift): string {
    return `${dayLabel.format(new Date(`${osloDay(shift.starts_at)}T12:00:00Z`))} ${shift.title} ${osloTime(shift.starts_at)}`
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
      run(() =>
        approveSimultaneousWork(week.group_id, target, member.volunteer_id),
      )
    }
  }

  function placeOn(
    placeId: number,
    volunteerId: number,
    override = false,
    helperName = "",
  ) {
    const member = members.get(volunteerId)
    const name = member?.name ?? helperName
    const shift = week.shifts.find(s =>
      s.places.some(p => p.place_id === placeId),
    )
    if (!shift) return
    const personFirst = choice?.volunteerId === volunteerId
    const observed = personFirst ? choice.asks : selection?.asks
    const key = personFirst ? shift.shift_id : volunteerId
    const fromAsk =
      observed?.has(key) || shift.requested_by.includes(volunteerId)
    const current = shift.requested_by.includes(volunteerId)
      ? shift.ask_revisions?.[volunteerId]
      : undefined
    const askRevision = observed?.has(key) ? observed.get(key) : current

    function forgetAsk() {
      // The next click is a new decision. Keep other Volunteers' evidence.
      select(previous => {
        if (!previous || previous.place.place_id !== placeId) return previous
        const asks = new Map(previous.asks)
        asks.delete(volunteerId)
        return { ...previous, asks }
      })
    }
    if (fromAsk && (!askRevision || askRevision !== current)) {
      forgetAsk()
      setChosen(null)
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
    if (!override && askRevision && observed && !observed.has(key)) {
      const asks = new Map(observed).set(key, askRevision)
      if (personFirst) setChosen({ ...choice, asks })
      else if (selection) select({ ...selection, asks })
    }
    const save = async () => {
      const result = await placeVolunteer({
        placeId,
        volunteerId,
        override,
        ...(fromAsk && { fromAsk: true, askRevision }),
        version: week.version,
      })
      if (!result.ok && result.code === "wish_changed") forgetAsk()
      return result
    }
    run(
      async () => {
        const answer = await save()
        if (
          !mounted.current ||
          answer.ok ||
          answer.code !== "absence_approval_required"
        )
          return answer
        const place = shift.places.find(p => p.place_id === placeId)
        if (!place) return answer
        const target = approvalTarget(shift, place)
        if (!confirmTarget(name, target)) return answer
        const approved = await approveSimultaneousWork(
          week.group_id,
          target,
          volunteerId,
        )
        if (!approved.ok) return approved
        if (!mounted.current)
          return { skipped: "placementSkipped", version: approved.version }
        return save()
      },
      {
        name,
        confirm: () => placeOn(placeId, volunteerId, true),
      },
      { expected: { placeId, volunteerId } },
    )
  }

  function moveTo(placeId: number, swapWith?: string, override = false) {
    if (!moving) return
    if (phone && !override) {
      const target = week.shifts.find(s =>
        s.places.some(p => p.place_id === placeId),
      )
      const place = target?.places.find(p => p.place_id === placeId)
      if (
        !target ||
        !place ||
        !window.confirm(
          [placeLabel(target, place), swapWith].filter(Boolean).join(" · "),
        )
      )
        return
    }
    const current = moving
    run(
      () =>
        movePlacement({
          placementId: current.placementId,
          placeId,
          exchange: swapWith !== undefined,
          override,
          version: week.version,
        }),
      {
        name: current.name,
        swapWith,
        confirm: () => {
          setMoving(current)
          moveTo(placeId, swapWith, true)
        },
      },
    )
  }

  // A refusal as text. A missing course is named, from the pool.
  function reasonText(reason: Reason): string {
    if (reason.code === "prerequisite_not_met") {
      const course = pool
        .flatMap(m => m.missing_courses)
        .find(c => c.course_id === reason.data.course_id)
      if (course) return t("confirm.missingCourse", { name: course.name })
    }
    if (reason.code === "not_qualified") {
      return t("confirm.notQualified", {
        kind: t(`kinds.${String(reason.data.place_kind)}`),
      })
    }
    return t.has(`errors.${reason.code}`)
      ? t(`errors.${reason.code}`, reason.data as Record<string, string>)
      : t("errors.generic")
  }

  function suggestionText(s: Suggestion): string {
    const role = s.role ? ` (${t(`roles.${s.role}`)})` : ""
    return `${t("board.suggested")}${role}: ${names.get(s.volunteer_id) ?? ""}`
  }

  // Why the engine chose them: their answer, and how little they have worked.
  function suggestionWhy(s: Suggestion): string {
    return t("board.suggestedWhy", {
      answer: t(`wish.${s.answer}`),
      count: s.shifts_so_far,
    })
  }

  // The free place's button in words: what a click does, and what the button shows.
  function placeLabel(shift: BoardShift, place: BoardPlace): string {
    const where = {
      kind: t(`kinds.${place.place_kind}`),
      shift: shiftName(shift),
    }
    if (moving) return t("move.hereLabel", { name: moving.name, ...where })
    if (chosenMember) {
      const fit = placeFit(chosenMember, shift, place)
      return [
        t("board.insertLabel", { name: chosenMember.name, ...where }),
        ...fit.missingCourses.map(name => t("board.missingCourse", { name })),
        ...fit.notes.map(note => t(`board.notes.${note}`)),
      ]
        .filter(Boolean)
        .join(". ")
    }
    const suggestion = suggestedFor.get(place.place_id)
    return [
      t("board.selectPlace", where),
      ...(suggestion
        ? [suggestionText(suggestion), suggestionWhy(suggestion)]
        : []),
    ].join(". ")
  }

  function chooseVolunteer(volunteerId: number, target = selected) {
    if (
      phone &&
      target &&
      !window.confirm(
        t("board.insertLabel", {
          name: members.get(volunteerId)?.name ?? "",
          kind: t(`kinds.${target.place.place_kind}`),
          shift: shiftName(target.shift),
        }),
      )
    )
      return
    if (target) placeOn(target.place.place_id, volunteerId)
  }

  // A pending request or leaving Week review dismisses the old question.
  const question = reviewKey && `${reviewing}:${summary.free}:${reviewKey}`
  const suggestionButton = useRef<HTMLButtonElement>(null)
  const staleQuestion = publishAsk !== null && publishAsk !== question
  useLayoutEffect(() => {
    if (!staleQuestion) return
    setPublishAsk(null)
    // Removing the modal can leave the keyboard on the document body.
    if (document.activeElement === document.body)
      suggestionButton.current?.focus()
  }, [staleQuestion])

  function accept(andPublish: boolean) {
    if (pending || retrying || !suggestions?.length || reviewed !== reviewKey)
      return
    if (andPublish && publishAsk !== question) return
    setPublishAsk(null)
    run(
      async () => {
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
        const placed = await acceptSuggestions({
          pairs: suggestions.map(s => ({
            placeId: s.place_id,
            volunteerId: s.volunteer_id,
            ...(s.ask_revision && { askRevision: s.ask_revision }),
          })),
          version: week.version,
        })
        if (!andPublish || !placed.ok) return placed
        if (!mounted.current)
          return { skipped: "publicationSkipped", version: placed.version }
        return publishWeek(placed.version ?? week.version)
      },
      undefined,
      andPublish ? { expected: { state: "published" } } : {},
    )
  }

  function publish() {
    setPublishAsk(null)
    run(() => publishWeek(week.version), undefined, {
      expected: { state: "published" },
    })
  }

  function publishWeek(version: number) {
    return setWeekState({
      groupId: week.group_id,
      week: week.week_start,
      publish: true,
      version,
    })
  }

  // Someone already on the chosen shift doesn't need it.
  const asks = (m: PoolMember) =>
    selected !== null &&
    asking.has(m.volunteer_id) &&
    !onSelectedIds.includes(m.volunteer_id)
  function historical(m: PoolMember) {
    if (
      !selected ||
      week.state !== "published" ||
      asks(m) ||
      m.week_off ||
      onSelectedIds.includes(m.volunteer_id)
    )
      return false
    return selected.shift.previous_wishes?.includes(m.volunteer_id) ?? false
  }
  const needsHere = (m: PoolMember) =>
    !asks(m) &&
    !historical(m) &&
    needsTrainingShift(m, week.group_id) &&
    !onSelectedIds.includes(m.volunteer_id)
  // In this order, whoever asked for the chosen shift first.
  const groupsOfPeople = [
    { id: "asks", title: t("pool.asks"), people: visiblePool.filter(asks) },
    {
      id: "history",
      title: t("pool.history"),
      people: visiblePool.filter(historical),
    },
    {
      id: "needs-shift",
      title: t("pool.needsShift"),
      people: visiblePool.filter(needsHere),
    },
    {
      id: "everyone-else",
      title: t("pool.others"),
      people: visiblePool.filter(
        m => !asks(m) && !historical(m) && !needsHere(m),
      ),
    },
  ].filter(group => group.people.length > 0)
  const trainedOnSelected = selected
    ? selected.shift.places.flatMap(place =>
        place.placements
          .filter(p => !p.absent)
          .flatMap(p => members.get(p.volunteer_id)?.trains ?? []),
      )
    : []

  function dayNames(days: string[]): string {
    return days
      .map(d => weekdayLabel.format(new Date(`${d}T12:00:00Z`)))
      .join(", ")
  }

  function renderMember(member: PoolMember) {
    const elsewhere = daysElsewhere(member, week.shifts)
    const answer = selected
      ? member.wishes[String(selected.shift.shift_id)]
      : day
        ? (dayAnswer(member, dayShiftIds) ?? undefined)
        : undefined
    return (
      <li key={member.volunteer_id}>
        <button
          type="button"
          disabled={pending}
          aria-pressed={selected ? undefined : chosen === member.volunteer_id}
          onClick={() => {
            if (selected) return chooseVolunteer(member.volunteer_id)
            setMoving(null)
            setChosen(
              chosen === member.volunteer_id
                ? null
                : {
                    volunteerId: member.volunteer_id,
                    asks: new Map(
                      week.shifts
                        .filter(s =>
                          s.requested_by.includes(member.volunteer_id),
                        )
                        .map(s => [
                          s.shift_id,
                          s.ask_revisions?.[member.volunteer_id],
                        ]),
                    ),
                  },
            )
          }}
          className={cn(
            selectionControlVariants({
              selected: false,
              size: "none",
            }),
            "flex w-full items-start justify-between gap-2 px-3 py-2 text-left",
            {
              "border-primary": member.trial !== null,
              "border-2 border-primary bg-primary/10":
                chosen === member.volunteer_id,
            },
          )}
        >
          <span className="flex flex-col">
            <span className="flex flex-wrap items-center gap-1">
              <span className="mr-0.5 font-heading">{member.name}</span>
              <QualificationMarks member={member} />
            </span>
            {asking.has(member.volunteer_id) && (
              <Tag
                className="w-fit text-xs normal-case tracking-normal"
                variant="outline"
              >
                {t("pool.requested")}
              </Tag>
            )}
            {suggestedHere === member.volunteer_id && (
              <Tag
                className="w-fit text-xs normal-case tracking-normal"
                variant="outline"
              >
                {t("pool.suggestedHere")}
              </Tag>
            )}
            {absentOnSelected.includes(member.volunteer_id) && (
              <Tag
                className="w-fit text-xs normal-case tracking-normal"
                variant="destructive"
              >
                {t("board.absent")}
              </Tag>
            )}
            {contextShiftIds.length > 0 &&
              otherWantDays(member, week.shifts, contextShiftIds).length >
                0 && (
                <span className="text-xs text-foreground-muted">
                  {t("pool.alsoWants", {
                    days: dayNames(
                      otherWantDays(member, week.shifts, contextShiftIds),
                    ),
                  })}
                </span>
              )}
            <span className="text-xs text-foreground-muted">
              {member.trial
                ? `${t("pool.trial", { days: daysUntil(member.trial.ends_on, today) })} · ${
                    member.trial.has_trial_shift
                      ? t("pool.trialShift")
                      : t("pool.noTrialShift")
                  }`
                : member.week_off
                  ? t("pool.weekOff")
                  : t("pool.shiftsThisWeek", {
                      count: member.shifts_this_week,
                      hours: hoursOf(member),
                    })}
            </span>
            {elsewhere.length > 0 && (
              <span className="text-xs text-foreground-muted">
                {t("pool.elsewhere", { days: dayNames(elsewhere) })}
              </span>
            )}
            {member.member_of !== week.group_id && (
              <span className="text-xs text-foreground-muted">
                {member.member_of_name
                  ? t("pool.otherGroup", { name: member.member_of_name })
                  : t("pool.otherGroupUnknown")}
              </span>
            )}
            {selected &&
              needsTrainingShift(member, week.group_id) &&
              !trainedOnSelected.includes(selected.place.place_kind) && (
                <span className="text-xs text-primary">
                  {t("pool.noTrainerHere")}
                </span>
              )}
            {member.missing_courses.length > 0 && (
              <span className="text-xs text-primary">
                {t("pool.missingCourses", {
                  names: member.missing_courses.map(c => c.name).join(", "),
                })}
              </span>
            )}
            {member.training.map(progress => (
              <span
                key={progress.place_kind}
                className="text-xs text-foreground-muted"
              >
                {t("pool.trainingProgress", {
                  kind: t(`kinds.${progress.place_kind}`),
                  // Past the number needed, "klar for godkjenning" says the rest.
                  done: Math.min(progress.done, progress.required),
                  required: progress.required,
                })}
                {progress.ready && ` · ${t("pool.readyToApprove")}`}
              </span>
            ))}
            {member.week_note && (
              <span className="text-xs italic text-foreground-muted">
                «{member.week_note}»
              </span>
            )}
          </span>
          {(selected || day) && (
            <Tag
              className="shrink-0 whitespace-nowrap normal-case tracking-normal"
              variant={
                member.week_off
                  ? "outline"
                  : answer === "cannot"
                    ? "destructive"
                    : answer === "want"
                      ? "success"
                      : "outline"
              }
            >
              {member.week_off
                ? t("pool.weekOff")
                : t(`wish.${answer ?? "none"}`)}
            </Tag>
          )}
        </button>
        {!selected && week.state === "published" && (
          <button
            type="button"
            disabled={pending}
            className="text-sm underline"
            onClick={() => approveElsewhere(member)}
          >
            {t("pool.approveElsewhere")}
          </button>
        )}
        <button
          type="button"
          disabled={pending}
          aria-label={t("qualifications.openFor", { name: member.name })}
          onClick={() => {
            // An earlier error on the board is not about this person.
            setFailure(null)
            setQualifying(member.volunteer_id)
          }}
          className="mt-1 text-xs text-foreground-muted underline underline-offset-2 hover:text-foreground"
        >
          {t("qualifications.open")}
        </button>
      </li>
    )
  }

  const errorText = failure
    ? failure.code === "not_found" && failure.data.kind === "Qualification"
      ? t("errors.qualificationElsewhere")
      : t.has(`errors.${failure.code}`)
        ? t(`errors.${failure.code}`, failure.data as Record<string, string>)
        : t("errors.generic")
    : null

  // A counter that has dropped to nothing points out nothing.
  const pointedOut = !compact && focus && summary[focus] > 0 ? focus : null

  useEffect(() => {
    if (!pointedOut) return
    document.querySelector("[data-pointed-out]")?.scrollIntoView({
      behavior: "smooth",
      block: "center",
      inline: "center",
    })
  }, [pointedOut])

  function counter(kind: BoardFocus, tag: ReactNode) {
    return (
      <button
        type="button"
        aria-pressed={pointedOut === kind}
        title={t("counters.pointOut")}
        onClick={() => {
          if (compact) setPlanning(true)
          setFocus(pointedOut === kind ? null : kind)
        }}
        className={cn(
          "focus-brutal rounded-base transition-opacity hover:opacity-80",
          pointedOut && pointedOut !== kind && "opacity-50",
          pointedOut === kind && "ring-2 ring-foreground ring-offset-2",
        )}
      >
        {tag}
      </button>
    )
  }

  return (
    <div
      ref={top}
      className="flex flex-col gap-6 scroll-mt-24 max-md:pb-[env(safe-area-inset-bottom)]"
    >
      {phone && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="neutral"
            aria-expanded={more}
            onClick={() => setMore(!more)}
          >
            {t("phone.more")}
          </Button>
          {(more || planning) && (
            <Button
              variant="neutral"
              onClick={() => {
                setPlanning(!planning)
                setMore(false)
                setSelected(null)
                setChosen(null)
                setDay(null)
                setMoving(null)
                setTiming(null)
              }}
            >
              {t(planning ? "phone.day" : "phone.plan")}
            </Button>
          )}
          {compact && selected && (
            <Button variant="neutral" onClick={() => setSelected(null)}>
              {t("phone.back")}
            </Button>
          )}
          {compact &&
            !selected &&
            week.state === "published" &&
            current >= today && (
              <DayLinkButton link={{ groupId: week.group_id, day: current }} />
            )}
        </div>
      )}
      {week.state === "draft" && (
        <Alert variant="warm">
          <AlertDescription>{t("header.draftNotice")}</AlertDescription>
        </Alert>
      )}

      <div
        hidden={phone && !more}
        className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between [&[hidden]]:hidden"
      >
        <div className="flex flex-wrap gap-2">
          {summary.problems > 0 &&
            counter(
              "problems",
              <Tag variant="destructive">
                {t("counters.problems", { count: summary.problems })}
              </Tag>,
            )}
          {summary.warnings > 0 &&
            counter(
              "warnings",
              <Tag className={warningTag}>
                {t("counters.warnings", { count: summary.warnings })}
              </Tag>,
            )}
          {summary.free > 0 ? (
            counter(
              "free",
              <Tag>{t("counters.free", { count: summary.free })}</Tag>,
            )
          ) : (
            <Tag>{t("counters.free", { count: summary.free })}</Tag>
          )}
          {summary.trialWithoutShift.length > 0 && (
            <button
              type="button"
              aria-pressed={filters.includes("trial")}
              title={t("counters.showInPool")}
              onClick={() => {
                if (compact) setPlanning(true)
                setFilters(current =>
                  current.includes("trial")
                    ? current.filter(f => f !== "trial")
                    : [...current, "trial"],
                )
              }}
              className={cn(
                "focus-brutal rounded-base transition-opacity hover:opacity-80",
                filters.includes("trial") &&
                  "ring-2 ring-foreground ring-offset-2",
              )}
            >
              <Tag className={warningTag}>
                {t("counters.trialWithoutShift", {
                  count: summary.trialWithoutShift.length,
                })}
              </Tag>
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {week.state === "draft" && (
            <Button
              disabled={pending}
              onClick={() =>
                run(() =>
                  copyPreviousWeek({
                    groupId: week.group_id,
                    week: week.week_start,
                    fromWeek: addDays(week.week_start, -7),
                    version: week.version,
                  }),
                )
              }
              size="sm"
              variant="neutral"
            >
              {t("actions.copyPrevious")}
            </Button>
          )}
          <Button onClick={downloadSheet} size="sm" variant="neutral">
            {t("actions.exportSheet")}
          </Button>
          <Button
            aria-expanded={reportOpen}
            // Red border, so testers find it.
            className="border-destructive"
            onClick={() => setReportOpen(open => !open)}
            size="sm"
            variant="neutral"
          >
            {t("actions.reportBug")}
          </Button>
          <Button
            disabled={pending}
            ref={suggestionButton}
            onClick={() => (reviewing ? showSuggestions(false) : reviewWeek())}
            size="sm"
            variant="neutral"
          >
            {!reviewing ? t("actions.suggest") : t("actions.hideSuggestions")}
          </Button>
          {suggestions !== null && suggestions.length > 0 && (
            <Button
              disabled={pending}
              onClick={() => accept(false)}
              size="sm"
              variant="neutral"
            >
              {t("actions.acceptAll", { count: suggestions.length })}
            </Button>
          )}
          <Button
            disabled={
              pending ||
              (week.state === "draft" &&
                summary.free > 0 &&
                result === undefined)
            }
            onClick={() => {
              if (
                phone &&
                !window.confirm(
                  t("phone.confirm", {
                    action: t(
                      week.state === "draft"
                        ? "actions.publish"
                        : "actions.unpublish",
                    ),
                    week: isoWeekNumber(week.week_start),
                    date: week.week_start,
                    problems: summary.problems,
                    warnings: summary.warnings,
                    free: summary.free,
                  }),
                )
              )
                return
              if (week.state === "published") {
                run(
                  () =>
                    setWeekState({
                      groupId: week.group_id,
                      week: week.week_start,
                      publish: false,
                      version: week.version,
                    }),
                  undefined,
                  { expected: { state: "draft" } },
                )
              } else if (summary.free > 0 && hints.length > 0) {
                setPublishAsk(question ?? null)
              } else {
                publish()
              }
            }}
            size="sm"
            variant={week.state === "draft" ? "default" : "neutral"}
          >
            {week.state === "draft"
              ? t("actions.publish")
              : t("actions.unpublish")}
          </Button>
        </div>
      </div>

      {reportOpen && (
        <ReportProblem
          page={`${pathname}?bar=${week.group_id}&uke=${week.week_start}`}
          onDone={() => setReportOpen(false)}
        />
      )}
      {reviewing && (retrying || result === undefined) && (
        <p role="status">{t("actions.loadingSuggestions")}</p>
      )}
      {reviewing && !retrying && result === null && (
        <Alert variant="destructive">
          <AlertDescription>
            {t("actions.failedSuggestions")}
            <Button size="sm" disabled={pending} onClick={retrySuggestions}>
              {t("actions.retrySuggestions")}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {suggestions !== null && suggestions.length === 0 && (
        <Alert>
          <AlertDescription>{t("actions.noSuggestions")}</AlertDescription>
        </Alert>
      )}
      {chosenMember && (
        <Alert>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <p>{t("pool.chosenPerson", { name: chosenMember.name })}</p>
            <Button onClick={() => setChosen(null)} size="sm" variant="neutral">
              {t("actions.clearChoice")}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {moving && (
        <Alert>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <p>{t("move.banner", { name: moving.name })}</p>
            <Button onClick={() => setMoving(null)} size="sm" variant="neutral">
              {t("move.cancel")}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {failure && !qualifyingMember && (
        <Alert variant="destructive">
          <AlertDescription>
            <p>{errorText}</p>
          </AlertDescription>
        </Alert>
      )}
      {confirm && (
        <ConfirmPlacement
          name={confirm.name}
          swapWith={confirm.swapWith}
          reasons={confirm.reasons.map(reasonText)}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            const go = confirm.confirm
            setConfirm(null)
            go()
          }}
        />
      )}
      {publishAsk && !staleQuestion && hints.length > 0 && (
        <PublishQuestion
          free={summary.free}
          count={hints.length}
          shown={suggestions !== null}
          onCancel={() => setPublishAsk(null)}
          onShow={() => {
            setPublishAsk(null)
            reviewWeek()
          }}
          onAccept={() => accept(true)}
          onPublish={() => publish()}
        />
      )}
      {qualifyingMember && (
        <QualificationsDialog
          disabled={pending}
          error={errorText}
          member={qualifyingMember}
          onClose={() => setQualifying(null)}
          onWeek={patch =>
            run(
              () =>
                setVolunteerWeek({
                  volunteerId: qualifyingMember.volunteer_id,
                  week: week.week_start,
                  ...patch,
                }),
              undefined,
              { keepSelected: true },
            )
          }
          onTrains={(kind, on) =>
            run(
              () =>
                setTakesTrainees({
                  groupId: week.group_id,
                  volunteerId: qualifyingMember.volunteer_id,
                  placeKind: kind,
                  takesTrainees: on,
                }),
              undefined,
              { keepSelected: true },
            )
          }
          onChange={(kind, status) => {
            if (
              status === "in_training" &&
              trainingHasNoEffect(qualifyingMember, kind)
            ) {
              // Saved nothing: the bar may have an approval of its own to keep.
              setFailure({
                code: "not_found",
                data: { kind: "Qualification" },
              })
              return
            }
            run(
              () =>
                status === "none"
                  ? removeQualification({
                      groupId: week.group_id,
                      volunteerId: qualifyingMember.volunteer_id,
                      placeKind: kind,
                    })
                  : setQualification({
                      groupId: week.group_id,
                      volunteerId: qualifyingMember.volunteer_id,
                      placeKind: kind,
                      status,
                    }),
              undefined,
              { keepSelected: true },
            )
          }}
        />
      )}
      {(saving || operations?.saving) && (
        <p
          aria-live="polite"
          className={
            phone
              ? "pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom)+1rem)] left-1/2 z-50 -translate-x-1/2 rounded-sm border border-border bg-background px-4 py-2 text-foreground shadow-lg"
              : "text-foreground-muted"
          }
        >
          {t("actions.working")}
        </p>
      )}

      {compact && !selected && (
        <PhoneDays
          week={week}
          day={current}
          onPick={chooseDate}
          seek={
            !picked && !explicitWeek && !next && !moving && !more && !pending
          }
        />
      )}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        {compact && selected ? null : grid.rows.length === 0 ? (
          <p className="text-foreground-muted">{t("board.noShifts")}</p>
        ) : (
          <div className="overflow-x-auto">
            {/* What the small buttons on a placed person do. */}
            <p className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-foreground-muted">
              <span className="inline-flex items-center gap-1">
                <ArrowLeftRight aria-hidden="true" className="size-4" />
                {t("board.legendMove")}
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock aria-hidden="true" className="size-4" />
                {t("board.legendTimes")}
              </span>
              <span className="inline-flex items-center gap-1">
                <X aria-hidden="true" className="size-4" />
                {t("board.legendRemove")}
              </span>
            </p>
            <div
              className={cn(
                "grid gap-x-2 gap-y-2",
                compact
                  ? "[&_button]:min-h-11 [&_button]:min-w-11"
                  : "min-w-[40rem]",
              )}
              style={{
                gridTemplateColumns: `repeat(${grid.days.length}, minmax(0, 1fr))`,
              }}
            >
              {!compact &&
                grid.days.map(d => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={day === d}
                    aria-label={t("pool.showDay", {
                      day: dayLabel.format(new Date(`${d}T12:00:00Z`)),
                    })}
                    onClick={() => setDay(day === d ? null : d)}
                    className={cn(
                      "cursor-pointer rounded-base px-2 py-1 text-left font-heading transition-colors hover:bg-secondary/40 focus-visible:outline-2 focus-visible:outline-primary",
                      {
                        "bg-secondary text-secondary-foreground hover:bg-secondary":
                          day === d,
                      },
                    )}
                  >
                    {dayLabel.format(new Date(`${d}T12:00:00Z`))}
                  </button>
                ))}
              {grid.rows.map(row => (
                <RowCells
                  key={`${row.title}-${row.cells.flat()[0]?.shift_id}`}
                  title={row.title}
                  days={grid.days}
                  cells={row.cells}
                  slots={row.slots}
                  activeDay={day}
                >
                  {(shift: BoardShift, slots: string[] | null) => (
                    <div
                      style={lineSpan(slots)}
                      data-pointed-out={
                        pointedOut && shiftHas(shift, pointedOut)
                          ? ""
                          : undefined
                      }
                      className={cn(
                        card,
                        "p-2 transition-opacity",
                        slots
                          ? "grid grid-rows-subgrid"
                          : "flex flex-col gap-2",
                        { "opacity-60": shift.cancelled },
                        pointedOut &&
                          !shiftHas(shift, pointedOut) &&
                          "opacity-30",
                      )}
                    >
                      <div
                        style={slots ? { gridRow: 1 } : undefined}
                        className="flex flex-col gap-1"
                      >
                        <ShiftStrip shift={shift} />
                        <div className="flex items-baseline justify-between gap-2 text-sm">
                          <span className="text-foreground-muted">
                            {osloTime(shift.starts_at)}–
                            {osloTime(shift.ends_at)}
                            {shift.title !== row.title && (
                              <span className="block font-heading text-foreground">
                                {shift.title}
                              </span>
                            )}
                          </span>
                          {shift.cancelled && (
                            <Tag variant="outline">{t("board.cancelled")}</Tag>
                          )}
                        </div>
                      </div>
                      {shift.places.map((place, placeIndex) => {
                        const free = isFree(place)
                        const replacement =
                          free && place.placements.length > 0
                            ? t("board.replacementFor", {
                                name: new Intl.ListFormat(locale).format(
                                  place.placements.map(p => p.name),
                                ),
                              })
                            : null
                        const isSelected =
                          selected?.place.place_id === place.place_id
                        const suggestion = suggestedFor.get(place.place_id)
                        const fit = chosenMember
                          ? placeFit(chosenMember, shift, place)
                          : null
                        return (
                          <div
                            key={place.place_id}
                            style={
                              slots
                                ? {
                                    gridRow:
                                      slots.indexOf(
                                        placeSlots(shift)[placeIndex],
                                      ) + 2,
                                  }
                                : undefined
                            }
                            className="flex flex-col gap-1"
                          >
                            {place.placements.map(p => (
                              <div
                                key={p.placement_id}
                                className={cn(
                                  "flex min-w-0 flex-col gap-1 rounded-base border border-border px-2 py-1 text-sm",
                                  pointedOut &&
                                    placementHas(p, pointedOut) &&
                                    pointedOutFrame,
                                )}
                              >
                                {/* The kind and the remove button on one line, so the name and
                                    the labels below get the whole width. */}
                                <div className="flex flex-wrap items-center justify-between gap-1">
                                  <span className="text-xs uppercase tracking-widest text-foreground-muted">
                                    {t(`kinds.${place.place_kind}`)}
                                  </span>
                                  <span className="flex items-center">
                                    {moving &&
                                    moving.placementId !== p.placement_id ? (
                                      <button
                                        type="button"
                                        disabled={pending}
                                        onClick={() =>
                                          moveTo(place.place_id, p.name)
                                        }
                                        className="focus-brutal rounded-base px-1 text-xs underline underline-offset-2"
                                      >
                                        {t("move.swap")}
                                      </button>
                                    ) : (
                                      <>
                                        <button
                                          type="button"
                                          aria-label={t("move.start", {
                                            name: p.name,
                                          })}
                                          aria-pressed={
                                            moving?.placementId ===
                                            p.placement_id
                                          }
                                          disabled={pending}
                                          onClick={() => {
                                            setChosen(null)
                                            setMoving(
                                              moving?.placementId ===
                                                p.placement_id
                                                ? null
                                                : {
                                                    placementId: p.placement_id,
                                                    name: p.name,
                                                  },
                                            )
                                          }}
                                          className="focus-brutal rounded-base -my-1 p-1 text-foreground-muted hover:text-foreground"
                                        >
                                          <ArrowLeftRight
                                            aria-hidden="true"
                                            className="size-4"
                                          />
                                        </button>
                                        <button
                                          type="button"
                                          aria-label={t("times.open", {
                                            name: p.name,
                                          })}
                                          aria-pressed={
                                            timing === p.placement_id
                                          }
                                          disabled={pending}
                                          onClick={() =>
                                            setTiming(
                                              timing === p.placement_id
                                                ? null
                                                : p.placement_id,
                                            )
                                          }
                                          className="focus-brutal rounded-base -my-1 p-1 text-foreground-muted hover:text-foreground"
                                        >
                                          <Clock
                                            aria-hidden="true"
                                            className="size-4"
                                          />
                                        </button>
                                      </>
                                    )}
                                    <button
                                      type="button"
                                      aria-label={t("actions.remove", {
                                        name: p.name,
                                      })}
                                      disabled={pending}
                                      onClick={() =>
                                        (!phone ||
                                          window.confirm(
                                            t("actions.remove", {
                                              name: p.name,
                                            }) +
                                              " · " +
                                              shiftName(shift),
                                          )) &&
                                        run(
                                          () =>
                                            removePlacement({
                                              placementId: p.placement_id,
                                              version: week.version,
                                            }),
                                          undefined,
                                          {
                                            expected: {
                                              remove: p.placement_id,
                                            },
                                          },
                                        )
                                      }
                                      className="focus-brutal rounded-base -my-1 p-1 text-foreground-muted hover:text-foreground"
                                    >
                                      <X
                                        aria-hidden="true"
                                        className="size-4"
                                      />
                                    </button>
                                  </span>
                                </div>
                                <div className="flex min-w-0 flex-col items-start gap-1">
                                  <span
                                    className={cn({ "line-through": p.absent })}
                                  >
                                    {p.name}
                                  </span>
                                  {(p.arrives_at || p.leaves_at) && (
                                    <span className="text-xs text-foreground-muted">
                                      {osloTime(
                                        p.arrives_at ?? shift.starts_at,
                                      )}
                                      –{osloTime(p.leaves_at ?? shift.ends_at)}
                                    </span>
                                  )}
                                  {timing === p.placement_id && (
                                    <PlacementTimes
                                      disabled={pending}
                                      ends={osloTime(shift.ends_at)}
                                      from={osloTime(
                                        p.arrives_at ?? shift.starts_at,
                                      )}
                                      starts={osloTime(shift.starts_at)}
                                      to={osloTime(
                                        p.leaves_at ?? shift.ends_at,
                                      )}
                                      onCancel={() => setTiming(null)}
                                      onSave={(from, to) =>
                                        run(() =>
                                          setPlacementTimes({
                                            placementId: p.placement_id,
                                            arrivesAt:
                                              from === osloTime(shift.starts_at)
                                                ? null
                                                : timeOnShift(shift, from),
                                            leavesAt:
                                              to === osloTime(shift.ends_at)
                                                ? null
                                                : timeOnShift(shift, to),
                                            version: week.version,
                                          }),
                                        )
                                      }
                                    />
                                  )}
                                  {trainingRoles(shift, members).has(
                                    p.placement_id,
                                  ) && (
                                    <Tag
                                      className="max-w-full text-left text-xs whitespace-normal normal-case tracking-normal"
                                      variant="outline"
                                    >
                                      {t(
                                        `roles.${trainingRoles(shift, members).get(p.placement_id)}`,
                                      )}
                                    </Tag>
                                  )}
                                  {p.absent && (
                                    <Tag
                                      className="text-xs"
                                      variant="destructive"
                                    >
                                      {t("board.absent")}
                                    </Tag>
                                  )}
                                  {p.absent && p.absence_message && (
                                    <span
                                      className="block max-w-full truncate text-xs text-foreground-muted"
                                      title={p.absence_message}
                                    >
                                      {p.absence_message}
                                    </span>
                                  )}
                                  {mergeCourseWarnings(p.warnings).map(w => (
                                    <Tag
                                      key={`${w.code}-${JSON.stringify(w.data)}`}
                                      className={cn(
                                        "max-w-full text-left text-xs whitespace-normal normal-case tracking-normal",
                                        w.severity !== "problem" && warningTag,
                                      )}
                                      variant={
                                        w.severity === "problem"
                                          ? "destructive"
                                          : "neutral"
                                      }
                                    >
                                      {warningText(w, shift)}
                                    </Tag>
                                  ))}
                                </div>
                              </div>
                            ))}
                            {free && !shift.cancelled && (
                              <button
                                type="button"
                                aria-pressed={
                                  chosenMember ? undefined : isSelected
                                }
                                aria-label={[
                                  placeLabel(shift, place),
                                  replacement,
                                ]
                                  .filter(Boolean)
                                  .join(". ")}
                                disabled={pending}
                                onClick={() =>
                                  moving
                                    ? moveTo(place.place_id)
                                    : chosenMember
                                      ? chooseVolunteer(
                                          chosenMember.volunteer_id,
                                          {
                                            place,
                                            shift,
                                          },
                                        )
                                      : setSelected(
                                          isSelected ? null : { place, shift },
                                        )
                                }
                                className={cn(
                                  "focus-brutal flex flex-col items-start rounded-base border-2 border-dashed px-2 py-1 text-left text-sm",
                                  pointedOut === "free" && pointedOutFrame,
                                  fit
                                    ? {
                                        "border-success bg-success/10":
                                          fit.tone === "good",
                                        "border-secondary": fit.tone === "ok",
                                        "border-border opacity-60":
                                          fit.tone === "poor",
                                      }
                                    : isSelected
                                      ? "border-primary text-primary"
                                      : suggestion
                                        ? "border-primary/50 bg-primary/5"
                                        : "border-border text-foreground-muted",
                                )}
                              >
                                <span className="text-xs uppercase tracking-widest">
                                  {t(`kinds.${place.place_kind}`)}
                                </span>
                                {replacement && (
                                  <span className="text-xs font-heading text-foreground">
                                    {replacement}
                                  </span>
                                )}
                                {fit && chosenMember ? (
                                  <>
                                    <span className="font-heading">
                                      {t("board.insert", {
                                        name: chosenMember.name,
                                      })}
                                    </span>
                                    {fit.missingCourses.map(course => (
                                      <span
                                        key={course}
                                        className="text-xs text-primary"
                                      >
                                        {t("board.missingCourse", {
                                          name: course,
                                        })}
                                      </span>
                                    ))}
                                    {fit.notes.map(note => (
                                      <span
                                        key={note}
                                        className="text-xs text-primary"
                                      >
                                        {t(`board.notes.${note}`)}
                                      </span>
                                    ))}
                                  </>
                                ) : moving ? (
                                  t("move.here", { name: moving.name })
                                ) : isSelected ? (
                                  t("board.choose")
                                ) : suggestion ? (
                                  <>
                                    <span>{suggestionText(suggestion)}</span>
                                    <span className="text-xs text-foreground-muted">
                                      {suggestionWhy(suggestion)}
                                    </span>
                                  </>
                                ) : (
                                  t("board.free")
                                )}
                              </button>
                            )}
                          </div>
                        )
                      })}
                      <div
                        style={
                          slots ? { gridRow: slots.length + 2 } : undefined
                        }
                        className="flex flex-col gap-2"
                      >
                        <SkjenkerCount
                          disabled={pending}
                          name={shiftName(shift)}
                          now={now}
                          shift={shift}
                          onAdd={() =>
                            changePlaces(shift, () =>
                              addSkjenkerPlace({
                                shiftId: shift.shift_id,
                                version: week.version,
                              }),
                            )
                          }
                          onRemove={placeId =>
                            changePlaces(shift, () =>
                              removePlace({ placeId, version: week.version }),
                            )
                          }
                        />
                        {shift.warnings.map(w => (
                          <Tag
                            key={`${w.code}-${JSON.stringify(w.data)}`}
                            className={cn(
                              "max-w-full text-left text-xs whitespace-normal normal-case tracking-normal",
                              w.severity !== "problem" && warningTag,
                              pointedOut &&
                                warningCounts(w, pointedOut) &&
                                pointedOutFrame,
                            )}
                            variant={
                              w.severity === "problem"
                                ? "destructive"
                                : "neutral"
                            }
                          >
                            {warningText(w, shift)}
                          </Tag>
                        ))}
                        <span className="text-xs text-foreground-muted">
                          {t("board.answers", shift.wish_counts)}
                        </span>
                        {week.state === "published" &&
                          !shift.cancelled &&
                          shift.requested_by.length > 0 && (
                            <button
                              type="button"
                              disabled={pending}
                              aria-label={t("board.showRequests")}
                              onClick={() => {
                                setChosen(null)
                                setSelected({
                                  place:
                                    shift.places.find(isFree) ??
                                    shift.places[0],
                                  shift,
                                })
                              }}
                              className="focus-brutal w-fit rounded-base"
                            >
                              <Tag
                                className="w-fit text-xs normal-case tracking-normal underline underline-offset-2"
                                variant="outline"
                              >
                                {t("board.requests", {
                                  count: shift.requested_by.length,
                                })}
                              </Tag>
                            </button>
                          )}
                        {chosenMember && (
                          <span className="text-xs font-heading">
                            {t("board.answerOf", {
                              name: chosenMember.name,
                              answer: t(
                                chosenMember.week_off
                                  ? "pool.weekOff"
                                  : `wish.${chosenMember.wishes[String(shift.shift_id)] ?? "none"}`,
                              ).toLocaleLowerCase(locale),
                            })}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </RowCells>
              ))}
            </div>
          </div>
        )}

        {/* Beside the board the pool stays in view and only its list scrolls,
            so the bottom of the pool is reached without scrolling the page. */}
        <aside
          hidden={compact && !selected}
          ref={poolRef}
          className={cn(
            card,
            "[&[hidden]]:hidden flex max-h-[36rem] min-h-0 flex-col gap-4 p-4 xl:sticky xl:top-24 xl:max-h-[calc(100dvh-7rem)] xl:self-start",
            { "border-secondary": day !== null && !selected },
          )}
          style={poolHeight ? { maxHeight: poolHeight } : undefined}
        >
          <h2 className="font-heading text-2xl">{t("pool.title")}</h2>
          {day && !selected ? (
            <div className="flex items-start justify-between gap-2 rounded-base bg-secondary/30 p-2 text-sm">
              <span>
                {t("pool.sortedByDay", {
                  day: dayLabel.format(new Date(`${day}T12:00:00Z`)),
                })}
              </span>
              <Button size="sm" variant="neutral" onClick={() => setDay(null)}>
                {t("pool.clearDay")}
              </Button>
            </div>
          ) : (
            <p className="text-sm text-foreground-muted">
              {selected
                ? t("pool.selected", {
                    shift: `${selected.shift.title} ${osloTime(selected.shift.starts_at)}`,
                    kind: t(`kinds.${selected.place.place_kind}`),
                  })
                : t("pool.pickPlace")}
            </p>
          )}
          {selected && isFree(selected.place) && (
            <button
              type="button"
              className="text-sm underline"
              onClick={async () => {
                const text = JSON.stringify(
                  approvalTarget(selected.shift, selected.place),
                )
                try {
                  await navigator.clipboard.writeText(text)
                } catch {
                  window.prompt(t("pool.copyTarget"), text)
                }
              }}
            >
              {t("pool.copyTarget")}
            </button>
          )}
          {selected && isFree(selected.place) && (
            <HelperSearch
              key={`${selected.place.place_id}:${week.version}`}
              placeId={selected.place.place_id}
              disabled={pending}
              onChoose={(id, name) =>
                placeOn(selected.place.place_id, id, false, name)
              }
            />
          )}
          {/* Free places are offered to volunteers only in published weeks. */}
          {day && !selected && week.state === "published" && day >= today && (
            <DayLinkButton link={{ groupId: week.group_id, day }} />
          )}
          <Input
            aria-label={t("pool.search")}
            onChange={event => setSearch(event.target.value)}
            placeholder={t("pool.search")}
            value={search}
          />
          <ToggleGroup<PoolFilter>
            onValueChange={setFilters}
            options={(
              ["noShift", "skiftleder", "notAnswered", "trial"] as const
            ).map(value => ({ value, label: t(`pool.filters.${value}`) }))}
            size="default"
            value={filters}
          />
          <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1">
            {visiblePool.length === 0 && (
              <p className="text-foreground-muted">{t("pool.empty")}</p>
            )}
            {groupsOfPeople.map(group => (
              <section
                key={group.id}
                aria-label={group.title}
                className="flex flex-col gap-2"
              >
                {/* Everyone in one group needs no heading. */}
                {groupsOfPeople[0].id !== "everyone-else" && (
                  <h3 className="font-heading">{group.title}</h3>
                )}
                {group.id === "history" && <p>{t("pool.reconfirm")}</p>}
                <ul className="flex flex-col gap-2">
                  {group.people.map(renderMember)}
                </ul>
              </section>
            ))}
          </div>
        </aside>
      </div>
    </div>
  )
}

// Matches xl:top-24 on the pool, below the site's sticky header.
const STICKY_TOP = 96
const BOTTOM_GAP = 16
// Below this the list would be too short to use; the pool then scrolls with the page.
const MIN_POOL_HEIGHT = 420

/**
 * The height that keeps the pool beside the board fully on screen: from where
 * it is now down to the bottom of the window. Measured again on scroll, so once
 * the pool sticks below the header it fills the window. Only when the pool is
 * beside the board (xl); below that it keeps its fixed height.
 */
function useFitToScreen(ref: RefObject<HTMLElement | null>): number | null {
  const [height, setHeight] = useState<number | null>(null)
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 80rem)")
    function measure() {
      const element = ref.current
      if (!element || !wide.matches) {
        setHeight(null)
        return
      }
      // The grid the pool sits in, not the pool: once stuck, the pool's own top
      // is where it sticks, not where it starts.
      const start = element.parentElement ?? element
      const top = Math.max(STICKY_TOP, start.getBoundingClientRect().top)
      const room = window.innerHeight - BOTTOM_GAP
      setHeight(
        Math.round(
          Math.min(room - STICKY_TOP, Math.max(MIN_POOL_HEIGHT, room - top)),
        ),
      )
    }
    measure()
    let frame = 0
    function onScroll() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    // Alerts and counters above the board move the pool when they come and go.
    const observer = new ResizeObserver(measure)
    observer.observe(document.body)
    window.addEventListener("resize", measure)
    wide.addEventListener("change", measure)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("scroll", onScroll)
      observer.disconnect()
      window.removeEventListener("resize", measure)
      wide.removeEventListener("change", measure)
    }
  }, [ref])
  return height
}

/** What a shift still needs, or that it is full, as a strip on top of its card. */
function ShiftStrip({ shift }: { shift: BoardShift }) {
  const t = useTranslations("Skiftlista")
  const locale = useLocale()
  const status = shiftStatus(shift)
  if (!status) return null
  return (
    <div
      className={cn(
        "-mx-2 -mt-2 rounded-t-base px-2 py-1 font-heading text-xs",
        status.state === "full"
          ? "bg-success/15 text-foreground"
          : "bg-destructive/10 text-foreground",
      )}
    >
      {status.state === "full"
        ? `✓ ${t("board.status.full")}`
        : t("board.status.missing", {
            list: new Intl.ListFormat(locale, { type: "conjunction" }).format(
              status.missing.map(([kind, count]) =>
                t(`board.status.kinds.${kind}`, { count }),
              ),
            ),
          })}
    </div>
  )
}

/** A row's cards span its lines: the time, one line per place, then warnings. */
function lineSpan(slots: string[] | null) {
  return slots ? { gridRow: `span ${slots.length + 2}` } : undefined
}

function RowCells({
  title,
  days,
  cells,
  slots,
  activeDay,
  children,
}: {
  title: string
  days: string[]
  cells: BoardShift[][]
  // With lines, the same place sits on the same line every day (CSS subgrid).
  slots: string[] | null
  activeDay: string | null
  children: (shift: BoardShift, slots: string[] | null) => ReactNode
}) {
  return (
    <>
      {/* The row's name as a heading across the days, so the days get the width. */}
      <div className="col-span-full pt-3 font-heading text-lg">{title}</div>
      {days.map((day, i) => (
        <div
          key={`${title}-${day}`}
          style={lineSpan(slots)}
          className={cn(
            "rounded-base",
            slots ? "grid grid-rows-subgrid" : "flex flex-col gap-2",
            {
              "bg-secondary/30 outline-4 outline-secondary/30":
                day === activeDay,
            },
          )}
        >
          {cells[i].map(shift =>
            slots ? (
              <Fragment key={shift.shift_id}>{children(shift, slots)}</Fragment>
            ) : (
              <div key={shift.shift_id}>{children(shift, null)}</div>
            ),
          )}
        </div>
      ))}
    </>
  )
}

/** "Lærer opp nye" and "Lærer opp skiftledere", for the approved. On from the start. */
/** The kinds an approved skiftleder trains for: new members (if an approved skjenker) and skiftledere. */
function trainerKinds(member: PoolMember): ("skjenker" | "skiftleder")[] {
  if (member.qualifications.skiftleder !== "approved") return []
  return (["skjenker", "skiftleder"] as const).filter(
    kind => member.qualifications[kind] === "approved",
  )
}

const markClass = "rounded-sm px-1 font-heading text-[11px] leading-4"

/** Short tags on the name line: what someone may stand as here, and whom they train. */
function QualificationMarks({ member }: { member: PoolMember }) {
  const t = useTranslations("Skiftlista")
  return (
    <>
      {QUALIFICATION_KINDS.map(kind => {
        const status = member.qualifications[kind]
        if (!status) return null
        return (
          <span
            key={kind}
            title={`${t(`kinds.${kind}`)}: ${t(`qualifications.${status}`)}`}
            className={cn(
              markClass,
              status === "approved"
                ? "bg-[var(--navy-100)] text-[var(--navy-900)]"
                : "border border-dashed border-border text-foreground-muted",
            )}
          >
            {t(`kindsShort.${kind}`)}
          </span>
        )
      })}
      {trainerKinds(member)
        .filter(kind => member.trains.includes(kind))
        .map(kind => (
          <span
            key={`trains-${kind}`}
            title={
              kind === "skjenker"
                ? t("pool.trainsNew")
                : t("pool.trainsSkiftleder")
            }
            className={cn(
              markClass,
              "inline-flex items-center gap-0.5 bg-[var(--green-100)] text-[var(--green-900)]",
            )}
          >
            <GraduationCap aria-hidden className="size-3" />
            {kind === "skjenker"
              ? t("pool.trainsNewShort")
              : t("kindsShort.skiftleder")}
          </span>
        ))}
    </>
  )
}

/** An on/off switch with its label on the left; a checkbox underneath. */
function Switch({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean
  disabled: boolean
  label: string
  onChange: (on: boolean) => void
}) {
  return (
    <label className="flex items-center justify-between gap-3 text-sm">
      {label}
      <input
        checked={checked}
        className="peer sr-only"
        disabled={disabled}
        aria-checked={checked}
        onChange={event => onChange(event.target.checked)}
        role="switch"
        type="checkbox"
      />
      <span
        aria-hidden
        className="relative h-5 w-9 shrink-0 rounded-full border-2 border-border bg-muted transition-colors after:absolute after:top-0.5 after:left-0.5 after:size-3 after:rounded-full after:bg-background after:transition-transform peer-checked:bg-success peer-checked:after:translate-x-4 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-border peer-disabled:opacity-50"
      />
    </label>
  )
}

const dialogClass =
  "m-auto w-full max-w-md rounded-sm border-2 border-border bg-background p-0 text-foreground shadow-lg backdrop:bg-black/50"

/** A modal <dialog>, opened when it mounts, like the booking form's terms. */
function useModal(onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    // Escape closes the dialog; tell the board.
    dialog?.addEventListener("close", onClose)
    return () => dialog?.removeEventListener("close", onClose)
  }, [onClose])
  return ref
}

/** Asks the leader before placing someone the rules would refuse. */
function ConfirmPlacement({
  name,
  swapWith,
  reasons,
  onConfirm,
  onCancel,
}: {
  name: string
  swapWith?: string
  reasons: string[]
  onConfirm: () => void
  onCancel: () => void
}) {
  const t = useTranslations("Skiftlista.confirm")
  const ref = useModal(onCancel)
  return (
    <dialog aria-labelledby="confirm-title" className={dialogClass} ref={ref}>
      <div className="flex flex-col gap-4 p-6">
        <h2 id="confirm-title" className="font-heading text-xl">
          {t("title")}
        </h2>
        <p>
          {swapWith === undefined
            ? t("intro", { name })
            : t("introSwap", { name, other: swapWith })}
        </p>
        <ul className="list-disc pl-5">
          {reasons.map(reason => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
        <p className="text-sm text-foreground-muted">{t("after")}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onCancel} size="sm" variant="neutral">
            {t("cancel")}
          </Button>
          <Button autoFocus onClick={onConfirm} size="sm">
            {t("ok")}
          </Button>
        </div>
      </div>
    </dialog>
  )
}

/**
 * Asked when a draft week with free places is published: show the engine's
 * suggestions first, or, when they are on screen, accept them and publish.
 */
function PublishQuestion({
  free,
  count,
  shown,
  onShow,
  onAccept,
  onPublish,
  onCancel,
}: {
  free: number
  count: number
  shown: boolean
  onShow: () => void
  onAccept: () => void
  onPublish: () => void
  onCancel: () => void
}) {
  const t = useTranslations("Skiftlista.publishAsk")
  const ref = useModal(onCancel)
  return (
    <dialog
      aria-labelledby="publish-ask-title"
      className={dialogClass}
      ref={ref}
    >
      <div className="flex flex-col gap-4 p-6">
        <h2 id="publish-ask-title" className="font-heading text-xl">
          {t("title")}
        </h2>
        <p>
          {t("free", { count: free })} {t("suggestions", { count })}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onCancel} size="sm" variant="neutral">
            {t("cancel")}
          </Button>
          <Button onClick={onPublish} size="sm" variant="neutral">
            {t("without")}
          </Button>
          <Button autoFocus onClick={shown ? onAccept : onShow} size="sm">
            {shown ? t("accept") : t("show")}
          </Button>
        </div>
      </div>
    </dialog>
  )
}

type QualificationChoice = "none" | "in_training" | "approved"
const QUALIFICATION_KINDS = ["skiftleder", "skjenker", "kokk"] as const

/**
 * Gives, approves or removes a qualification on this bar, without a verv and
 * so without penguin points: for example kokk for someone who was a chef and
 * now works in a bar.
 */
function QualificationsDialog({
  member,
  disabled,
  error,
  onWeek,
  onChange,
  onTrains,
  onClose,
}: {
  member: PoolMember
  disabled: boolean
  // What went wrong with the last change, shown in the dialog.
  error: string | null
  onWeek: (patch: { off?: boolean; note?: string | null }) => void
  onChange: (
    kind: (typeof QUALIFICATION_KINDS)[number],
    status: QualificationChoice,
  ) => void
  onTrains: (kind: "skjenker" | "skiftleder", on: boolean) => void
  onClose: () => void
}) {
  const t = useTranslations("Skiftlista")
  const ref = useModal(onClose)
  const [note, setNote] = useState(member.week_note ?? "")
  const noteId = useId()
  const trains = trainerKinds(member)

  function kindRow(kind: (typeof QUALIFICATION_KINDS)[number]) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id={`q-${kind}`} className="font-heading">
          {t(`kinds.${kind}`)}
        </span>
        <SegmentedControl<QualificationChoice>
          aria-labelledby={`q-${kind}`}
          onValueChange={value => {
            if (!disabled) onChange(kind, value)
          }}
          options={(["none", "in_training", "approved"] as const).map(
            value => ({
              value,
              label: t(`qualifications.${value}`),
              disabled,
            }),
          )}
          value={member.qualifications[kind] ?? "none"}
        />
      </div>
    )
  }

  return (
    <dialog
      aria-labelledby="qualifications-title"
      className={dialogClass}
      ref={ref}
    >
      <div className="flex flex-col gap-3 p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="qualifications-title" className="font-heading text-xl">
              {member.name}
            </h2>
            <p className="text-sm text-foreground-muted">
              {member.week_off
                ? t("pool.weekOff")
                : t("pool.shiftsThisWeek", {
                    count: member.shifts_this_week,
                    hours: hoursOf(member),
                  })}
            </p>
          </div>
          <button
            type="button"
            aria-label={t("qualifications.close")}
            onClick={onClose}
            className="rounded-sm p-1 text-foreground-muted hover:text-foreground"
          >
            <X aria-hidden className="size-5" />
          </button>
        </div>
        <h3 className="font-heading">{t("qualifications.heading")}</h3>
        <p className="text-sm text-foreground-muted">
          {t("qualifications.intro")}
        </p>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {kindRow("skiftleder")}
        {/* Only an approved skiftleder trains others. */}
        {trains.length > 0 && (
          <div className="flex flex-col gap-2 border-l-2 border-success pl-3">
            {trains.map(kind => (
              <Switch
                key={kind}
                checked={member.trains.includes(kind)}
                disabled={disabled}
                label={
                  kind === "skjenker"
                    ? t("pool.trainsNew")
                    : t("pool.trainsSkiftleder")
                }
                onChange={on => onTrains(kind, on)}
              />
            ))}
          </div>
        )}
        {kindRow("skjenker")}
        <div className="border-t-2 border-border pt-3">{kindRow("kokk")}</div>
        <div className="flex flex-col gap-3 border-t-2 border-border pt-3">
          <h3 className="font-heading">{t("weekPanel.heading")}</h3>
          <Switch
            checked={member.week_off}
            disabled={disabled}
            label={t("weekPanel.off")}
            onChange={off => onWeek({ off })}
          />
          <label className="flex flex-col gap-1" htmlFor={noteId}>
            <span className="text-sm">{t("weekPanel.note")}</span>
            <Textarea
              id={noteId}
              maxLength={WEEK_NOTE_MAX_LENGTH}
              onChange={event => setNote(event.target.value)}
              rows={2}
              value={note}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button
              disabled={disabled || note === (member.week_note ?? "")}
              onClick={() => onWeek({ note: note.trim() === "" ? null : note })}
              size="sm"
              variant="neutral"
            >
              {t("weekPanel.saveNote")}
            </Button>
            <Button onClick={onClose} size="sm" variant="neutral">
              {t("qualifications.close")}
            </Button>
          </div>
        </div>
      </div>
    </dialog>
  )
}
