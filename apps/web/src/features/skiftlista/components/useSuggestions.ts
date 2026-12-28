import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
} from "react"
import { useRouter } from "@/i18n/navigation"
import type { BoardWeek, Suggestion } from "../domain/types"
import type { useChanges } from "./useChanges"

export function useSuggestions({
  week,
  suggestionRequest,
  initiallyShown,
  compact,
  free,
  pending,
  saveSuggestions,
}: {
  week: BoardWeek
  suggestionRequest: Promise<Suggestion[] | null>
  initiallyShown: boolean
  compact: boolean
  free: number
} & Pick<ReturnType<typeof useChanges>, "pending" | "saveSuggestions">) {
  const router = useRouter()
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

  const [publishAsk, setPublishAsk] = useState<string | null>(null)
  // A pending request or leaving Week review dismisses the old question.
  const question = reviewKey && `${reviewing}:${free}:${reviewKey}`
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
    saveSuggestions(suggestions, andPublish, () => showSuggestions(false))
  }

  return {
    hints,
    reviewing,
    suggestions,
    awaitingResult: result === undefined,
    status:
      retrying || result === undefined
        ? "loading"
        : result === null
          ? "failed"
          : "ready",
    retry: retrySuggestions,
    button: suggestionButton,
    show: () => showSuggestions(true),
    hide: () => showSuggestions(false),
    questionOpen: !!publishAsk && !staleQuestion && hints.length > 0,
    ask: () => setPublishAsk(question ?? null),
    dismiss: () => setPublishAsk(null),
    accept: () => accept(false),
    acceptAndPublish: () => accept(true),
  }
}
