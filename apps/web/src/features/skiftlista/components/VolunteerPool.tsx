import { GraduationCap } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { type RefObject, useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { selectionControlVariants } from "@/components/ui/selection-control"
import { Tag } from "@/components/ui/tag"
import { ToggleGroup } from "@/components/ui/toggle-group"
import { cn } from "@/lib/utils"

import {
  dayAnswer,
  daysElsewhere,
  isFree,
  needsTrainingShift,
  osloTime,
  otherWantDays,
  type PoolFilter,
  type SelectedPlace,
} from "../domain/board"
import {
  daysUntil,
  hoursOf,
  poolView,
  QUALIFICATION_KINDS,
  trainerKinds,
} from "../domain/pool"
import type {
  ApprovalTarget,
  BoardWeek,
  PoolMember,
  Suggestion,
} from "../domain/types"
import { DayLinkButton } from "./DayLinkButton"
import { HelperSearch } from "./HelperSearch"

// Board is keyed by session, Bar and Week. The phone date belongs to navigation.
export function usePool(
  week: BoardWeek,
  pool: PoolMember[],
  members: ReadonlyMap<number, PoolMember>,
  selected: SelectedPlace | null,
  hints: Suggestion[],
) {
  const [filters, setFilters] = useState<PoolFilter[]>([])
  const [search, setSearch] = useState("")
  // A day picked in the header: the pool is sorted by the answers for that day.
  const [day, setDay] = useState<string | null>(null)

  function toggleTrial() {
    setFilters(current =>
      current.includes("trial")
        ? current.filter(f => f !== "trial")
        : [...current, "trial"],
    )
  }
  return {
    view: poolView(week, pool, members, selected, hints, {
      day,
      filters,
      search,
    }),
    filters,
    setFilters,
    search,
    setSearch,
    day,
    setDay,
    toggleTrial,
    trial: filters.includes("trial"),
  }
}

export function VolunteerPool({
  controls,
  week,
  selected,
  chosen,
  hidden,
  pending,
  today,
  dayLabel,
  target,
  onChoose,
  onHelper,
  approveElsewhere,
  onQualify,
}: {
  controls: ReturnType<typeof usePool>
  week: BoardWeek
  selected: SelectedPlace | null
  chosen: number | undefined
  hidden: boolean
  pending: boolean
  today: string
  dayLabel: Intl.DateTimeFormat
  target: ApprovalTarget | null
  onChoose: (id: number) => void
  onHelper: (placeId: number, id: number, name: string) => void
  approveElsewhere: (member: PoolMember) => void
  onQualify: (id: number) => void
}) {
  const t = useTranslations("Skiftlista")
  const locale = useLocale()
  const { filters, setFilters, search, setSearch, day, setDay } = controls
  const {
    groups,
    asking,
    dayShiftIds,
    contextShiftIds,
    absentOnSelected,
    suggestedHere,
    trainedOnSelected,
  } = controls.view
  const groupsOfPeople = (["asks", "history", "needsShift", "others"] as const)
    .filter(id => groups[id].length)
    .map(id => ({ id, title: t(`pool.${id}`), people: groups[id] }))
  const poolRef = useRef<HTMLElement>(null)
  const poolHeight = useFitToScreen(poolRef)
  const weekdayLabel = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    timeZone: "UTC",
  })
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
          onClick={() => onChoose(member.volunteer_id)}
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
          onClick={() => onQualify(member.volunteer_id)}
          className="mt-1 text-xs text-foreground-muted underline underline-offset-2 hover:text-foreground"
        >
          {t("qualifications.open")}
        </button>
      </li>
    )
  }

  return (
    <aside
      hidden={hidden}
      ref={poolRef}
      className={cn(
        "rounded-base border-2 border-border bg-card shadow-shadow",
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
            const text = JSON.stringify(target)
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
          onChoose={(id, name) => onHelper(selected.place.place_id, id, name)}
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
        {groupsOfPeople.length === 0 && (
          <p className="text-foreground-muted">{t("pool.empty")}</p>
        )}
        {groupsOfPeople.map(group => (
          <section
            key={group.id}
            aria-label={group.title}
            className="flex flex-col gap-2"
          >
            {/* Everyone in one group needs no heading. */}
            {groupsOfPeople[0].id !== "others" && (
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
