import { useTranslations } from "next-intl"
import { useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

/** Arrive and leave times for one person on a shift, for sharing a place. */
export function PlacementTimes({
  from,
  to,
  starts,
  ends,
  disabled,
  onSave,
  onCancel,
}: {
  from: string
  to: string
  starts: string
  ends: string
  disabled: boolean
  onSave: (from: string, to: string) => void
  onCancel: () => void
}) {
  const t = useTranslations("Skiftlista.times")
  const [arrives, setArrives] = useState(from)
  const [leaves, setLeaves] = useState(to)
  const id = useId()
  return (
    <div className="flex w-full flex-col gap-2 rounded-base border border-border p-2">
      <label
        className="flex items-center justify-between gap-2 text-xs"
        htmlFor={`${id}-from`}
      >
        {t("from")}
        <Input
          id={`${id}-from`}
          className="w-24"
          onChange={event => setArrives(event.target.value)}
          type="time"
          value={arrives}
        />
      </label>
      <label
        className="flex items-center justify-between gap-2 text-xs"
        htmlFor={`${id}-to`}
      >
        {t("to")}
        <Input
          id={`${id}-to`}
          className="w-24"
          onChange={event => setLeaves(event.target.value)}
          type="time"
          value={leaves}
        />
      </label>
      <div className="flex flex-wrap gap-1">
        <Button
          disabled={disabled}
          onClick={() => onSave(arrives, leaves)}
          size="sm"
        >
          {t("save")}
        </Button>
        <Button
          disabled={disabled}
          onClick={() => onSave(starts, ends)}
          size="sm"
          variant="neutral"
        >
          {t("whole")}
        </Button>
        <Button onClick={onCancel} size="sm" variant="neutral">
          {t("cancel")}
        </Button>
      </div>
    </div>
  )
}
