import {
  filterPool,
  needsTrainingShift,
  osloDay,
  type PoolFilter,
  rankByDay,
  rankPool,
  type SelectedPlace,
} from "./board"
import type { BoardWeek, PoolMember, Suggestion } from "./types"

export const QUALIFICATION_KINDS = ["skiftleder", "skjenker", "kokk"] as const
/** The kinds an approved skiftleder trains for: new members (if an approved skjenker) and skiftledere. */
export function trainerKinds(
  member: PoolMember,
): ("skjenker" | "skiftleder")[] {
  if (member.qualifications.skiftleder !== "approved") return []
  return (["skjenker", "skiftleder"] as const).filter(
    kind => member.qualifications[kind] === "approved",
  )
}
/** Hours this week, to the nearest half. */
export function hoursOf(member: PoolMember): number {
  return Math.round(member.minutes_this_week / 30) / 2
}

export function daysUntil(day: string, today: string): number {
  const ms = Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)
  return Math.max(0, Math.round(ms / 86400000))
}

export function poolView(
  week: BoardWeek,
  pool: PoolMember[],
  members: ReadonlyMap<number, PoolMember>,
  selected: SelectedPlace | null,
  hints: Suggestion[],
  {
    day,
    filters,
    search,
  }: { day: string | null; filters: PoolFilter[]; search: string },
) {
  const dayShiftIds = day
    ? week.shifts
        .filter(s => !s.cancelled && osloDay(s.starts_at) === day)
        .map(s => s.shift_id)
    : []
  const filteredPool = filterPool(pool, filters, search, week.group_id)
  // Who asks for the chosen shift, or for a shift on the chosen day.
  const asking = new Set(
    selected
      ? selected.shift.requested_by
      : week.shifts
          .filter(s => dayShiftIds.includes(s.shift_id))
          .flatMap(s => s.requested_by),
  )
  const weekShiftIds = week.shifts
    .filter(s => !s.cancelled)
    .map(s => s.shift_id)
  // The engine's choice for the chosen place.
  const suggestedHere = selected
    ? (hints.find(h => h.place_id === selected.place.place_id)?.volunteer_id ??
      null)
    : null
  // Who is already on the chosen shift, and who of them reported absence.
  const onSelected = selected
    ? selected.shift.places.flatMap(place => place.placements)
    : []
  const onSelectedIds = onSelected.map(p => p.volunteer_id)
  const absentOnSelected = onSelected
    .filter(p => p.absent)
    .map(p => p.volunteer_id)
  // The shifts the pool is answering for: the chosen place's, or the day's.
  const contextShiftIds = selected
    ? [selected.shift.shift_id]
    : day
      ? dayShiftIds
      : []
  const trainedOnSelected = selected
    ? selected.shift.places.flatMap(place =>
        place.placements
          .filter(p => !p.absent)
          .flatMap(p => members.get(p.volunteer_id)?.trains ?? []),
      )
    : []
  const visiblePool =
    day && !selected
      ? rankByDay(filteredPool, dayShiftIds, week.group_id, weekShiftIds)
      : rankPool(
          filteredPool,
          selected
            ? {
                shiftId: selected.shift.shift_id,
                kind: selected.place.place_kind,
                trainedOnShift: trainedOnSelected,
                suggested: suggestedHere,
                requested: selected.shift.requested_by,
                weekShiftIds,
                onShift: onSelectedIds,
              }
            : null,
          week.group_id,
        )
  // Someone already on the chosen shift doesn't need it.
  const asks = (m: PoolMember) =>
    selected !== null &&
    asking.has(m.volunteer_id) &&
    !onSelectedIds.includes(m.volunteer_id)
  function historical(m: PoolMember) {
    if (
      !selected ||
      week.state !== "published" ||
      asks(m) ||
      m.week_off ||
      onSelectedIds.includes(m.volunteer_id)
    )
      return false
    return selected.shift.previous_wishes?.includes(m.volunteer_id) ?? false
  }

  const groups = {
    asks: [] as PoolMember[],
    history: [] as PoolMember[],
    needsShift: [] as PoolMember[],
    others: [] as PoolMember[],
  }
  for (const member of visiblePool) {
    if (asks(member)) groups.asks.push(member)
    else if (historical(member)) groups.history.push(member)
    else if (
      needsTrainingShift(member, week.group_id) &&
      !onSelectedIds.includes(member.volunteer_id)
    )
      groups.needsShift.push(member)
    else groups.others.push(member)
  }
  return {
    groups,
    asking,
    dayShiftIds,
    contextShiftIds,
    absentOnSelected,
    suggestedHere,
    trainedOnSelected,
  }
}
