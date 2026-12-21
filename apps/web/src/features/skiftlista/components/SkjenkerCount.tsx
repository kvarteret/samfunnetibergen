"use client"

import { Minus, Plus } from "lucide-react"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { cn } from "@/lib/utils"
import { MAX_PLACES_ON_SHIFT, skjenkerPlaces } from "../domain/board"
import type { BoardShift } from "../domain/types"

type Blocked = "full" | "fewest" | "taken"

// The number of skjenkere on a shift, with a button to take one place away and one to add
// one. A button that can't be used says why when it is clicked. Nothing on a shift where the
// number can't be changed.
export function SkjenkerCount({
  shift,
  name,
  now,
  disabled,
  onAdd,
  onRemove,
}: {
  shift: BoardShift
  // The shift's day, title and time, for screen readers.
  name: string
  now: number
  disabled: boolean
  onAdd: () => void
  onRemove: (placeId: number) => void
}) {
  const t = useTranslations("Skiftlista.skjenkere")
  // The button that was refused.
  const [asked, setAsked] = useState<"add" | "remove" | null>(null)
  const places = skjenkerPlaces(shift, now)
  if (!places) return null
  const { remove } = places
  const removeBlocked = "blocked" in remove ? remove.blocked : null
  // Read from the shift as it is now, so the reason goes away when it no longer holds.
  const reason: Blocked | null =
    asked === "add"
      ? places.addBlocked
      : asked === "remove"
        ? removeBlocked
        : null

  function button(blocked: Blocked | null) {
    return cn(
      "focus-brutal rounded-base border border-border p-0.5 hover:text-foreground",
      { "opacity-40": blocked },
    )
  }

  return (
    <div className="flex flex-col gap-1 text-xs text-foreground-muted">
      <fieldset
        aria-label={t("label", { shift: name })}
        className="flex items-center gap-2"
      >
        <button
          type="button"
          aria-disabled={removeBlocked !== null}
          aria-label={t("remove", { shift: name })}
          disabled={disabled}
          onClick={() => {
            setAsked(removeBlocked ? "remove" : null)
            if ("placeId" in remove) onRemove(remove.placeId)
          }}
          className={button(removeBlocked)}
        >
          <Minus aria-hidden="true" className="size-4" />
        </button>
        <span>{t("count", { count: places.count })}</span>
        <button
          type="button"
          aria-disabled={places.addBlocked !== null}
          aria-label={t("add", { shift: name })}
          disabled={disabled}
          onClick={() => {
            setAsked(places.addBlocked ? "add" : null)
            if (!places.addBlocked) onAdd()
          }}
          className={button(places.addBlocked)}
        >
          <Plus aria-hidden="true" className="size-4" />
        </button>
      </fieldset>
      <p aria-live="polite" className="empty:hidden">
        {reason && t(`blocked.${reason}`, { max: MAX_PLACES_ON_SHIFT })}
      </p>
    </div>
  )
}
