import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import type { SelectedPlace } from "../domain/board"
import {
  approvalEvidence,
  type Choice,
  forgetAsk,
  resolveChoice,
  selectPlace,
  selectVolunteer,
  startMove,
} from "../domain/selection"
import type { BoardPlacement, BoardWeek, PoolMember } from "../domain/types"

export function useSelection(
  week: BoardWeek,
  members: ReadonlyMap<number, PoolMember>,
) {
  const shifts = week.shifts
  const [choice, setChoice] = useState<Choice | null>(null)
  const { current, selected, moving, chosenMember } = resolveChoice(
    choice,
    shifts,
    members,
  )
  if (current !== choice) setChoice(current)

  const latest = useRef({ week, members })
  const active = useRef<{
    choice: Choice | null
    placeId: number
    volunteerId: number
    evidence: string | null
  } | null>(null)

  // Retire on the first invalid committed snapshot. Returning to the same
  // IDs later must never resume an earlier approval.
  useLayoutEffect(() => {
    latest.current = { week, members }
    const attempt = active.current
    if (
      attempt &&
      (attempt.choice !== choice ||
        attempt.evidence !==
          approvalEvidence(week, members, attempt.placeId, attempt.volunteerId))
    )
      active.current = null
  }, [choice, week, members])

  function trackPlacement(
    observed: Choice | null,
    placeId: number,
    volunteerId: number,
  ) {
    const attempt = {
      choice: observed,
      placeId,
      volunteerId,
      evidence: approvalEvidence(week, members, placeId, volunteerId),
    }
    // An override callback keeps the original Ask even if a refresh has
    // already arrived before the first request of this attempt.
    const snapshot = latest.current
    active.current =
      attempt.evidence ===
      approvalEvidence(snapshot.week, snapshot.members, placeId, volunteerId)
        ? attempt
        : null
    return {
      current: () =>
        !!observed && !!attempt.evidence && active.current === attempt,
      finish: () => {
        if (active.current === attempt) active.current = null
      },
    }
  }

  const cancel = useCallback(() => {
    active.current = null
    setChoice(null)
  }, [])

  useEffect(() => {
    if (!choice) return
    function onEscape(event: KeyboardEvent) {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.isComposing ||
        document.querySelector("dialog[open]")
      )
        return
      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.closest(
            "input, textarea, select, [contenteditable], [role=textbox]",
          ))
      )
        return
      cancel()
    }
    document.addEventListener("keydown", onEscape)
    return () => document.removeEventListener("keydown", onEscape)
  }, [choice, cancel])

  return {
    choice,
    selected,
    moving,
    chosenMember,
    cancel,
    trackPlacement,
    choosePlace: (target: SelectedPlace | null) =>
      setChoice(target && selectPlace(target)),
    chooseMember: (id: number) =>
      setChoice(
        chosenMember?.volunteer_id === id ? null : selectVolunteer(shifts, id),
      ),
    toggleMove: (p: BoardPlacement) =>
      setChoice(moving?.placement_id === p.placement_id ? null : startMove(p)),
    remember: (observed: Choice | null) => setChoice(observed),
    forget: (observed: Choice | null, id: number) =>
      setChoice(previous =>
        previous === observed ? forgetAsk(previous, id) : previous,
      ),
  }
}
