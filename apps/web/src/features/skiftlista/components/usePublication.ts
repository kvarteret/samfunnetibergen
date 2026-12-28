import { useTranslations } from "next-intl"
import { useLayoutEffect, useRef, useState } from "react"
import { type BoardSummary, isoWeekNumber } from "../domain/board"
import type { BoardWeek } from "../domain/types"
import type { useChanges } from "./useChanges"
import type { useSuggestions } from "./useSuggestions"

export function usePublication({
  week,
  summary,
  phone,
  compact,
  openWeek,
  proposal,
  pending,
  publication,
  publishWeek,
  withdrawWeek,
}: {
  week: BoardWeek
  summary: BoardSummary
  phone: boolean
  compact: boolean
  openWeek: () => void
  proposal: ReturnType<typeof useSuggestions>
} & Pick<
  ReturnType<typeof useChanges>,
  "pending" | "publication" | "publishWeek" | "withdrawWeek"
>) {
  const t = useTranslations("Skiftlista")
  const [publishAsk, setPublishAsk] = useState<string | null>(null)
  // A pending request or leaving Week review dismisses the old question.
  const question =
    proposal.reviewKey &&
    `${proposal.reviewing}:${summary.free}:${proposal.reviewKey}`
  const staleQuestion = publishAsk !== null && publishAsk !== question
  useLayoutEffect(() => {
    if (!staleQuestion) return
    setPublishAsk(null)
    // Removing the modal can leave the keyboard on the document body.
    if (document.activeElement === document.body)
      proposal.button.current?.focus()
  }, [staleQuestion, proposal.button])

  const reviewInstructions = useRef<HTMLParagraphElement>(null)
  const [reviewedVersion, setReviewedVersion] = useState<number | null>(null)
  if (
    reviewedVersion !== null &&
    (!publication || compact || reviewedVersion !== week.version)
  )
    setReviewedVersion(null)
  const needsReview =
    publication &&
    publication.lastVersion !== week.version &&
    reviewedVersion !== week.version

  function publish() {
    dismiss()
    publishWeek()
  }

  function dismiss() {
    setPublishAsk(null)
  }

  const offerSuggestions =
    !publication && week.state === "draft" && summary.free > 0
  const questionOpen =
    !!publishAsk && !staleQuestion && proposal.hints.length > 0

  function request(keyboard: boolean) {
    if (needsReview) {
      if (keyboard) reviewInstructions.current?.focus()
      openWeek()
      proposal.hide()
      setReviewedVersion(week.version)
      return
    }
    if (
      phone &&
      !window.confirm(
        t("phone.confirm", {
          action: t(
            week.state === "draft" ? "actions.publish" : "actions.unpublish",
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
    if (week.state === "published") withdrawWeek()
    else if (offerSuggestions && proposal.hints.length > 0)
      setPublishAsk(question ?? null)
    else publish()
  }

  return {
    needsReview,
    reviewInstructions,
    showInstructions: needsReview || reviewedVersion !== null,
    disabled: pending || (offerSuggestions && proposal.awaitingResult),
    label: needsReview
      ? t("recovery.review")
      : publication
        ? t("recovery.publishOnly")
        : week.state === "draft"
          ? t("actions.publish")
          : t("actions.unpublish"),
    request,
    questionOpen,
    dismiss,
    publish,
    acceptAndPublish: () => {
      if (!questionOpen) return
      dismiss()
      proposal.acceptAndPublish()
    },
  }
}
