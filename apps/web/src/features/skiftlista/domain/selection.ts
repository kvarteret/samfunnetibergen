import { isFree, refreshSelection, type SelectedPlace } from "./board"
import type { BoardPlacement, BoardShift, BoardWeek, PoolMember } from "./types"

// Presence with an undefined revision is still an Ask. Never treat it as manual.
type Evidence = ReadonlyMap<number, string | undefined>
export type Choice =
  | {
      kind: "place"
      shiftId: number
      placeId: number
      free: boolean
      asks: Evidence
    }
  | { kind: "volunteer"; volunteerId: number; asks: Evidence }
  | { kind: "move"; placementId: number; placeId: number; volunteerId: number }

export function selectPlace({ shift, place }: SelectedPlace): Choice {
  return {
    kind: "place",
    shiftId: shift.shift_id,
    placeId: place.place_id,
    free: isFree(place),
    asks: new Map(
      shift.requested_by.map(id => [id, shift.ask_revisions?.[id]]),
    ),
  }
}

export function selectVolunteer(
  shifts: BoardShift[],
  volunteerId: number,
): Choice {
  return {
    kind: "volunteer",
    volunteerId,
    asks: new Map(
      shifts
        .filter(s => s.requested_by.includes(volunteerId))
        .map(s => [s.shift_id, s.ask_revisions?.[volunteerId]]),
    ),
  }
}

export function startMove(p: BoardPlacement): Choice {
  return {
    kind: "move",
    placementId: p.placement_id,
    placeId: p.place_id,
    volunteerId: p.volunteer_id,
  }
}

export function resolveChoice(
  choice: Choice | null,
  shifts: BoardShift[],
  members: ReadonlyMap<number, PoolMember>,
) {
  const selected =
    choice?.kind === "place" ? refreshSelection(shifts, choice) : null
  const chosenMember =
    choice?.kind === "volunteer" ? members.get(choice.volunteerId) : undefined
  let moving: BoardPlacement | undefined
  if (choice?.kind === "move") {
    for (const shift of shifts) {
      if (shift.cancelled) continue
      moving = shift.places
        .find(p => p.place_id === choice.placeId)
        ?.placements.find(
          p =>
            p.placement_id === choice.placementId &&
            p.volunteer_id === choice.volunteerId,
        )
      if (moving) break
    }
  }
  // Requests can open an occupied Place. Once it becomes free, protect it
  // from being filled by another Planner just like a directly chosen Place.
  const current =
    choice?.kind === "place" &&
    selected &&
    !choice.free &&
    isFree(selected.place)
      ? { ...choice, free: true }
      : selected || chosenMember || moving
        ? choice
        : null
  return { current, selected, chosenMember, moving }
}

export function placementAsk(
  choice: Choice | null,
  shift: BoardShift,
  volunteerId: number,
) {
  const key = choice?.kind === "volunteer" ? shift.shift_id : volunteerId
  const asks = choice && choice.kind !== "move" ? choice.asks : undefined
  const requested = shift.requested_by.includes(volunteerId)
  const current = requested ? shift.ask_revisions?.[volunteerId] : undefined
  const fromAsk = !!asks?.has(key) || requested
  const askRevision = asks?.has(key) ? asks.get(key) : current
  const stale = fromAsk && (!askRevision || askRevision !== current)
  const observed =
    choice && choice.kind !== "move" && askRevision && !asks?.has(key)
      ? { ...choice, asks: new Map(asks).set(key, askRevision) }
      : choice
  return { fromAsk, askRevision, stale, observed }
}

export function forgetAsk(choice: Choice | null, volunteerId: number) {
  if (choice?.kind === "volunteer") return null
  if (choice?.kind !== "place") return choice
  const asks = new Map(choice.asks)
  asks.delete(volunteerId)
  return { ...choice, asks }
}

// A refusal applies to this version and these participants only. Ask
// revisions stay bound to the original request for Personal's lock check.
export function confirmationTarget(
  week: BoardWeek,
  members: ReadonlyMap<number, PoolMember>,
  placeId: number,
  volunteerId?: number,
) {
  const shift = week.shifts.find(s =>
    s.places.some(p => p.place_id === placeId),
  )
  const place = shift?.places.find(p => p.place_id === placeId)
  if (!shift || shift.cancelled || !place) return null
  return JSON.stringify([
    week.version,
    week.state,
    shift.shift_id,
    shift.starts_at,
    shift.ends_at,
    place.position,
    place.place_kind,
    place.placements.map(p => [
      p.placement_id,
      p.volunteer_id,
      p.absent,
      p.name,
    ]),
    volunteerId === undefined ? null : members.get(volunteerId)?.name,
  ])
}

// Approval is a separate write. Even an unchanged Week version can hide
// a withdrawn Ask, a new Ask, or a replacement from the same Volunteer.
export function approvalEvidence(
  week: BoardWeek,
  members: ReadonlyMap<number, PoolMember>,
  placeId: number,
  volunteerId: number,
) {
  const target = confirmationTarget(week, members, placeId, volunteerId)
  const shift = week.shifts.find(s =>
    s.places.some(p => p.place_id === placeId),
  )
  if (!target || !shift) return null
  const requested = shift.requested_by.includes(volunteerId)
  return JSON.stringify([
    target,
    requested,
    requested ? shift.ask_revisions?.[volunteerId] : null,
  ])
}
