"use client"

import { useLocale, useTranslations } from "next-intl"
import { useLayoutEffect, useRef, useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { loadNumbers, saveNumber } from "../actions/numbers"

type Result = Awaited<ReturnType<typeof loadNumbers>>
type Row = Exclude<Result, string>[number]
type Draft = { original: Row; value: string }
function override(value: string) {
  return value === "" ? null : Number(value)
}

export function ShiftNumbers({ group }: { group: number }) {
  const t = useTranslations("Skiftlista.numbers")
  const weekday = new Intl.DateTimeFormat(useLocale(), {
    weekday: "long",
    timeZone: "UTC",
  })
  function describe(row: Row) {
    return [
      weekday.format(Date.UTC(2024, 0, 1 + row.weekday)),
      row.title,
      row.start_time.slice(0, 5) + "–" + row.end_time.slice(0, 5),
    ].join(" · ")
  }
  const [rows, setRows] = useState<Row[]>([])
  const [drafts, setDrafts] = useState<Record<number, Draft>>({})
  const [uncertain, setUncertain] = useState<Draft>()
  const [reloadId, setReloadId] = useState<number>()
  const reload = reloadId !== undefined
  const [message, setMessage] = useState("")
  const [pending, start] = useTransition()
  const panel = useRef<HTMLDetailsElement>(null)
  const focus = useRef<{ id: number; source: Element | null } | null>(null)
  useLayoutEffect(() => {
    if (pending || focus.current === null) return
    const { id, source } = focus.current
    focus.current = null
    const details = panel.current
    if (
      !details?.open ||
      (document.activeElement !== document.body &&
        document.activeElement !== source)
    )
      return
    const target = details.querySelector<HTMLElement>(
      reload ? "[data-reload]" : `[data-row="${id}"] :enabled`,
    )
    ;(target ?? details.querySelector("summary"))?.focus()
  })

  function discard(id: number) {
    setDrafts(previous => {
      const next = { ...previous }
      delete next[id]
      return next
    })
  }
  function request(edit?: Draft) {
    if (pending || (edit && reload)) return
    const id = edit?.original.template_id
    if (panel.current?.contains(document.activeElement) && (edit || reload))
      focus.current = {
        id: id ?? reloadId ?? 0,
        source: document.activeElement,
      }
    setMessage("")
    start(async () => {
      const result = await (edit
        ? saveNumber(group, {
            template_id: edit.original.template_id,
            expected: edit.original.number_override,
            expected_weekday: edit.original.weekday,
            number: override(edit.value),
          })
        : loadNumbers(group)
      ).catch(() => "unavailable" as const)
      if (typeof result === "string") {
        if (result === "login" || result === "denied") {
          setRows([])
          setDrafts({})
          setUncertain(undefined)
          setReloadId(0)
        } else if (!edit || (result !== "duplicate" && result !== "invalid")) {
          setReloadId(id ?? reloadId ?? 0)
        }
        const unknown = result === "unavailable" && (edit ?? uncertain)
        if (unknown) setUncertain(unknown)
        setMessage(unknown ? t("uncertain") : t(result))
        return
      }
      setReloadId(undefined)
      setRows(result)
      const attempted = edit ?? uncertain
      if (!attempted) return
      setUncertain(undefined)
      const row = result.find(
        r => r.template_id === attempted.original.template_id,
      )
      if (
        row &&
        row.weekday === attempted.original.weekday &&
        row.number_override === override(attempted.value)
      ) {
        discard(row.template_id)
        setMessage(t(edit ? "saved" : "confirmed", { label: describe(row) }))
      } else setMessage(t("check"))
    })
  }
  const missing = Object.values(drafts).filter(
    d => !rows.some(row => row.template_id === d.original.template_id),
  )
  return (
    <details
      ref={panel}
      className="rounded-xl border p-4"
      onToggle={event => {
        if (event.currentTarget.open) request()
        else focus.current = null
      }}
    >
      <summary className="cursor-pointer py-2 font-semibold">
        {t("title")}
      </summary>
      <p>{t("help")}</p>
      <p role="status" className="py-2">
        {pending ? t("wait") : message}
      </p>
      {reload && (
        <Button data-reload="" disabled={pending} onClick={() => request()}>
          {t("reload")}
        </Button>
      )}
      {!pending && !reload && rows.length === 0 && <p>{t("empty")}</p>}
      {missing.map(({ original, value }, index) => (
        <p key={original.template_id} data-row={original.template_id}>
          {describe(original)} · {value || t("auto")} · {t("inactive")}
          <Button
            disabled={pending}
            onClick={event => {
              if (document.activeElement === event.currentTarget) {
                const next = missing[index + 1] ?? missing[index - 1]
                focus.current = {
                  id:
                    next?.original.template_id ??
                    rows.find(row => drafts[row.template_id])?.template_id ??
                    0,
                  source: event.currentTarget,
                }
              }
              discard(original.template_id)
            }}
          >
            {t("discard")}
          </Button>
        </p>
      ))}
      {rows.map(row => {
        const id = row.template_id
        const label = describe(row)
        const draft = drafts[id]
        const conflict =
          draft &&
          (draft.original.number_override !== row.number_override ||
            draft.original.weekday !== row.weekday)
        const value = draft?.value ?? String(row.number_override ?? "")
        return (
          <form
            key={id}
            data-row={id}
            className="flex flex-wrap items-end gap-3 border-t py-3"
            onSubmit={event => {
              event.preventDefault()
              if (!conflict) request(draft ?? { original: row, value })
            }}
          >
            <label className="grid grow gap-1">
              {label}
              <span>{t("current", { n: row.shift_number ?? "–" })}</span>
              {conflict && (
                <span role="alert">
                  {t("conflict")} {describe(draft.original)}
                </span>
              )}
              <input
                className="min-h-11 rounded-lg border px-3"
                type="number"
                name="number"
                min="1"
                max="32767"
                step="1"
                placeholder={t("auto")}
                value={value}
                onChange={event => {
                  const next = event.currentTarget.value
                  if (next === String(row.number_override ?? "")) discard(id)
                  else
                    setDrafts({
                      ...drafts,
                      [id]: { original: row, value: next },
                    })
                }}
                disabled={pending || reload || !!conflict}
              />
            </label>
            {conflict ? (
              <Button
                type="button"
                disabled={pending || reload}
                onClick={() => {
                  focus.current = { id, source: document.activeElement }
                  discard(id)
                }}
              >
                {t("discard")}
              </Button>
            ) : (
              <Button
                type="submit"
                disabled={pending || reload}
                aria-label={[t("save"), label].join(" ")}
              >
                {t("save")}
              </Button>
            )}
          </form>
        )
      })}
    </details>
  )
}
