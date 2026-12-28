"use client"

import { useTranslations } from "next-intl"
import { useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { findHelper } from "../actions/helpers"

type Props = {
  placeId: number
  disabled: boolean
  onChoose: (id: number, name: string) => void
}

export function HelperSearch({ placeId, disabled, onChoose }: Props) {
  const t = useTranslations("Skiftlista.pool")
  const [busy, start] = useTransition()
  const [match, setMatch] = useState<Awaited<ReturnType<typeof findHelper>>>()
  return (
    <form
      className="grid gap-2"
      onSubmit={event => {
        event.preventDefault()
        const name = String(new FormData(event.currentTarget).get("name") ?? "")
        setMatch(undefined)
        start(async () => {
          setMatch(await findHelper(placeId, name).catch(() => null))
        })
      }}
    >
      <Input
        name="name"
        required
        maxLength={200}
        autoComplete="off"
        disabled={busy || disabled}
        aria-label={t("helperName")}
        placeholder={t("helperName")}
        onChange={() => setMatch(undefined)}
      />
      <Button type="submit" variant="neutral" disabled={busy || disabled}>
        {t("helperSearch")}
      </Button>
      <div aria-live="polite">
        {match === null && t("helperMissing")}
        {match && (
          <Button
            type="button"
            disabled={busy || disabled}
            onClick={() => {
              // A refusal can leave this Place selected with the same Week version.
              setMatch(undefined)
              onChoose(match.volunteer_id, match.name)
            }}
          >
            {match.name}
          </Button>
        )}
      </div>
    </form>
  )
}
