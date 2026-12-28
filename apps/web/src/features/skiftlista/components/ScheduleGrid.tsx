import { ArrowLeftRight, Clock, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { type CSSProperties, Fragment, type ReactNode, useMemo } from "react"
import { cn } from "@/lib/utils"
import { buildGrid } from "../domain/board"
import { dayGrid } from "../domain/phone"
import type { BoardShift, BoardWeek } from "../domain/types"
import { PhoneDays } from "./PhoneDays"

type View =
  | { mode: "day"; date: string; onPick: (date: string) => void; seek: boolean }
  | {
      mode: "week"
      dayLabel: Intl.DateTimeFormat
      setDay: (day: string | null) => void
    }

export type ShiftLayout = {
  title: string
  slots: string[] | null
  style?: CSSProperties
}

type RenderShift = (shift: BoardShift, layout: ShiftLayout) => ReactNode

export function ScheduleGrid({
  week,
  view,
  activeDay,
  selected,
  renderShift,
  renderPool,
}: {
  week: BoardWeek
  view: View
  activeDay: string | null
  selected: boolean
  renderShift: RenderShift
  renderPool: (hidden: boolean) => ReactNode
}) {
  const t = useTranslations("Skiftlista")
  const whole = useMemo(() => buildGrid(week), [week])
  const grid = view.mode === "day" ? dayGrid(whole, view.date) : whole
  return (
    <>
      {view.mode === "day" && !selected && (
        <PhoneDays
          week={week}
          day={view.date}
          onPick={view.onPick}
          seek={view.seek}
        />
      )}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        {view.mode === "day" && selected ? null : grid.rows.length === 0 ? (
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
                view.mode === "day"
                  ? "[&_button]:min-h-11 [&_button]:min-w-11"
                  : "min-w-[40rem]",
              )}
              style={{
                gridTemplateColumns: `repeat(${grid.days.length}, minmax(0, 1fr))`,
              }}
            >
              {view.mode === "week" && (
                <WeekHeadings
                  days={grid.days}
                  day={activeDay}
                  dayLabel={view.dayLabel}
                  setDay={view.setDay}
                />
              )}
              {grid.rows.map(row => (
                <RowCells
                  key={`${row.title}-${row.cells.flat()[0]?.shift_id}`}
                  title={row.title}
                  days={grid.days}
                  cells={row.cells}
                  slots={row.slots}
                  activeDay={activeDay}
                  renderShift={renderShift}
                />
              ))}
            </div>
          </div>
        )}

        {renderPool(view.mode === "day" && !selected)}
      </div>
    </>
  )
}

function WeekHeadings({
  days,
  day,
  dayLabel,
  setDay,
}: {
  days: string[]
  day: string | null
  dayLabel: Intl.DateTimeFormat
  setDay: (day: string | null) => void
}) {
  const t = useTranslations("Skiftlista")
  return days.map(d => (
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
  ))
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
  renderShift,
}: {
  title: string
  days: string[]
  cells: BoardShift[][]
  // With lines, the same place sits on the same line every day (CSS subgrid).
  slots: string[] | null
  activeDay: string | null
  renderShift: RenderShift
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
              <Fragment key={shift.shift_id}>
                {renderShift(shift, { title, slots, style: lineSpan(slots) })}
              </Fragment>
            ) : (
              <div key={shift.shift_id}>
                {renderShift(shift, { title, slots })}
              </div>
            ),
          )}
        </div>
      ))}
    </>
  )
}
