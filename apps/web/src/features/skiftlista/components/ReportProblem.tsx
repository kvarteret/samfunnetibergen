import { useTranslations } from "next-intl"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Textarea } from "@/components/ui/textarea"

/**
 * "Meld feil eller forslag": sent through the website's /api/feedback, which forwards it to
 * Kvarteret Personal, which makes a Linear issue, as the site's other
 * feedback does.
 */
export function ReportProblem({
  page,
  onDone,
}: {
  page: string
  onDone: () => void
}) {
  const t = useTranslations("Skiftlista.report")
  const [kind, setKind] = useState<"bug" | "feature">("bug")
  const [message, setMessage] = useState("")
  const [state, setState] = useState<
    "idle" | "sending" | "sent" | "failed" | "empty"
  >("idle")

  async function send() {
    if (!message.trim()) {
      setState("empty")
      return
    }
    setState("sending")
    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          type: kind,
          page: `skiftlista ${page}`,
        }),
      })
      setState(response.ok ? "sent" : "failed")
      if (response.ok) setMessage("")
    } catch {
      setState("failed")
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-base border-2 border-destructive bg-card p-4">
      <p className="font-heading" id="skiftlista-report-kind">
        {t("kindLabel")}
      </p>
      <SegmentedControl<"bug" | "feature">
        aria-labelledby="skiftlista-report-kind"
        onValueChange={value => {
          setKind(value)
          if (state === "sent") setState("idle")
        }}
        options={[
          { value: "bug", label: t("kindBug") },
          { value: "feature", label: t("kindIdea") },
        ]}
        value={kind}
      />
      <label className="font-heading" htmlFor="skiftlista-report">
        {kind === "bug" ? t("label") : t("ideaLabel")}
      </label>
      <Textarea
        id="skiftlista-report"
        aria-invalid={state === "empty"}
        onChange={event => {
          setMessage(event.target.value)
          if (state === "empty") setState("idle")
        }}
        placeholder={kind === "bug" ? t("placeholder") : t("ideaPlaceholder")}
        rows={4}
        value={message}
      />
      {state === "empty" && (
        <p className="text-sm text-destructive">{t("empty")}</p>
      )}
      {state === "sent" && <p aria-live="polite">{t("sent")}</p>}
      {state === "failed" && (
        <p className="text-sm text-destructive" role="alert">
          {t("failed")}
        </p>
      )}
      <div className="flex gap-2">
        <Button disabled={state === "sending"} onClick={send} size="sm">
          {t("send")}
        </Button>
        <Button onClick={onDone} size="sm" variant="neutral">
          {t("close")}
        </Button>
      </div>
    </div>
  )
}
