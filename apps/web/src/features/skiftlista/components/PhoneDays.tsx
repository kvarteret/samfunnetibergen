import { useLocale, useTranslations } from "next-intl"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { useRouter } from "@/i18n/navigation"
import { findNextDay } from "../actions/nextDay"
import { addDays } from "../domain/board"
import { dayMark, weekDays } from "../domain/phone"
import type { BoardWeek } from "../domain/types"

export function usePhone() {
  const [phone, setPhone] = useState(false)
  useEffect(() => {
    const query = window.matchMedia("(max-width: 47.999rem)")
    function sync() {
      setPhone(query.matches)
    }
    sync()
    query.addEventListener("change", sync)
    return () => query.removeEventListener("change", sync)
  }, [])
  return phone
}

export function PhoneDays({
  week,
  day,
  seek,
  onPick,
}: {
  week: BoardWeek
  day: string
  seek: boolean
  onPick: (day: string) => void
}) {
  const t = useTranslations("Skiftlista.phone")
  const locale = useLocale()
  const router = useRouter()
  const [status, setStatus] = useState<"empty" | "unavailable" | "searching">(
    "searching",
  )
  const [batch, setBatch] = useState(0)
  const groupId = week.group_id
  useEffect(() => {
    if (!seek) return
    let active = true
    findNextDay(groupId, batch).then(
      result => {
        if (!active) return
        if (result.status === "found")
          router.replace(`/skiftlista?bar=${groupId}&dag=${result.day}`)
        else setStatus(result.status)
      },
      () => {
        if (active) setStatus("unavailable")
      },
    )
    return () => {
      active = false
    }
  }, [seek, groupId, router, batch])
  const format = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    timeZone: "UTC",
  })
  return (
    <div>
      <div className="grid grid-cols-7 gap-1">
        {weekDays(week.week_start).map(d => {
          const mark = dayMark(week.shifts, d)
          const label = format.format(new Date(d))
          const number = Number(d.slice(-2))
          return (
            <button
              type="button"
              key={d}
              aria-label={`${label} ${number}, ${t(mark)}`}
              aria-pressed={day === d}
              onClick={() => onPick(d)}
              className="focus-brutal flex min-h-16 flex-col items-center justify-center rounded-base text-xs aria-pressed:bg-secondary aria-pressed:text-secondary-foreground"
            >
              {label}
              <strong className="text-base">{number}</strong>
              <span aria-hidden="true">
                {{ none: "–", missing: "!", full: "✓", asking: "?" }[mark]}
              </span>
            </button>
          )
        })}
      </div>
      {seek && (
        <p role="status">
          {status === "empty"
            ? t("empty", { date: addDays(week.week_start, 34 + batch * 28) })
            : t(status)}
        </p>
      )}
      {seek && status === "empty" && (
        <Button
          variant="neutral"
          onClick={() => {
            setStatus("searching")
            setBatch(n => n + 1)
          }}
        >
          {t("further")}
        </Button>
      )}
    </div>
  )
}
