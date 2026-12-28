"use server"

import {
  type ActionResult,
  type ApprovalTarget,
  approvalTargetSchema,
  placeKindSchema,
} from "../domain/types"
import { callShifts, type PersonalResult } from "../server/personal"

/**
 * The leader's changes to a week. Each one runs on the Next server as the
 * logged-in leader and returns Personal's error code for the board to show, or
 * the new version. A change to the week sends the version it read. What is kept
 * per person (qualifications, a week off, the week note) has no version.
 * Personal checks every rule and permission; nothing here decides who may do what.
 */

function result(answer: PersonalResult<unknown>): ActionResult {
  return answer.ok
    ? { ok: true, version: answer.version }
    : { ok: false, code: answer.code, data: answer.data }
}

function positive(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0
}

function validVersion(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0
}

function date(value: string): boolean {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function validRevision(value: string | undefined) {
  return (
    value === undefined ||
    (typeof value === "string" && /^[a-f0-9]{64}$/.test(value))
  )
}

function invalid(): ActionResult {
  return { ok: false, code: "invalid_input", data: {} }
}

export async function approveSimultaneousWork(
  groupId: number,
  target: ApprovalTarget,
  volunteerId: number,
): Promise<ActionResult> {
  if (
    ![groupId, volunteerId].every(positive) ||
    !approvalTargetSchema.safeParse(target).success
  )
    return invalid()
  return result(
    await callShifts(
      `/groups/${groupId}/places/${target.place_id}/absence-approval`,
      null,
      {
        method: "POST",
        body: { volunteer_id: volunteerId, target },
      },
    ),
  )
}

export async function placeVolunteer(input: {
  fromAsk?: boolean
  askRevision?: string
  placeId: number
  volunteerId: number
  override: boolean
  version: number
}): Promise<ActionResult> {
  if (
    !input ||
    !positive(input.placeId) ||
    !positive(input.volunteerId) ||
    !validVersion(input.version) ||
    !validRevision(input.askRevision) ||
    (input.fromAsk !== undefined && typeof input.fromAsk !== "boolean") ||
    typeof input.override !== "boolean"
  )
    return invalid()
  return result(
    await callShifts(`/places/${input.placeId}/placements`, null, {
      method: "POST",
      body: {
        volunteer_id: input.volunteerId,
        override: input.override,
        ...(input.fromAsk && { from_ask: true }),
        ...(input.askRevision && { ask_revision: input.askRevision }),
      },
      version: input.version,
    }),
  )
}

export async function removePlacement(input: {
  placementId: number
  version: number
}): Promise<ActionResult> {
  if (!input || !validVersion(input.version) || !positive(input.placementId))
    return invalid()
  return result(
    await callShifts(`/placements/${input.placementId}`, null, {
      method: "DELETE",
      version: input.version,
    }),
  )
}

export async function addSkjenkerPlace(input: {
  shiftId: number
  version: number
}): Promise<ActionResult> {
  if (!input || !validVersion(input.version) || !positive(input.shiftId))
    return invalid()
  return result(
    await callShifts(`/shifts/${input.shiftId}/places`, null, {
      method: "POST",
      body: { place_kind: "skjenker" },
      version: input.version,
    }),
  )
}

/** Personal refuses when someone holds the place. */
export async function removePlace(input: {
  placeId: number
  version: number
}): Promise<ActionResult> {
  if (!input || !validVersion(input.version) || !positive(input.placeId))
    return invalid()
  return result(
    await callShifts(`/places/${input.placeId}`, null, {
      method: "DELETE",
      version: input.version,
    }),
  )
}

/**
 * Places every suggestion in turn, each with the version the previous one
 * returned. Stops at the first refusal, so the leader sees what is left.
 */
export async function acceptSuggestions(input: {
  pairs: { placeId: number; volunteerId: number; askRevision?: string }[]
  version: number
}): Promise<ActionResult & { placed: number; lastVersion?: number }> {
  if (
    !input ||
    !Array.isArray(input.pairs) ||
    !input.pairs.length ||
    !validVersion(input.version)
  )
    return { ...invalid(), placed: 0 }
  let version = input.version
  let placed = 0
  for (const pair of input.pairs) {
    if (
      !pair ||
      !validRevision(pair.askRevision) ||
      !positive(pair.placeId) ||
      !positive(pair.volunteerId)
    ) {
      return { ...invalid(), placed, lastVersion: version }
    }
    let answer: PersonalResult<unknown>
    try {
      answer = await callShifts<unknown>(
        `/places/${pair.placeId}/placements`,
        null,
        {
          method: "POST",
          body: {
            volunteer_id: pair.volunteerId,
            override: false,
            from_suggestion: true,
            ...(pair.askRevision && { ask_revision: pair.askRevision }),
          },
          version,
        },
      )
    } catch {
      return {
        ok: false,
        code: "unavailable",
        data: {},
        placed,
        lastVersion: version,
      }
    }
    if (!answer.ok) return { ...result(answer), placed, lastVersion: version }
    placed += 1
    // The save succeeded. Without its version we must refresh before another write.
    if (answer.version === null || answer.version <= version) {
      return {
        ok: false,
        code: "week_version_missing",
        data: {},
        placed,
        lastVersion: version,
      }
    }
    version = answer.version
  }
  return { ok: true, version, placed }
}

export async function setWeekState(input: {
  groupId: number
  week: string
  publish: boolean
  version: number
}): Promise<ActionResult> {
  if (
    !input ||
    !validVersion(input.version) ||
    !positive(input.groupId) ||
    !date(input.week) ||
    typeof input.publish !== "boolean"
  )
    return invalid()
  const action = input.publish ? "publish" : "unpublish"
  return result(
    await callShifts(
      `/groups/${input.groupId}/weeks/${input.week}/${action}`,
      null,
      {
        method: "POST",
        version: input.version,
      },
    ),
  )
}

export async function copyPreviousWeek(input: {
  groupId: number
  week: string
  fromWeek: string
  version: number
}): Promise<ActionResult> {
  if (
    !input ||
    !validVersion(input.version) ||
    !positive(input.groupId) ||
    !date(input.week) ||
    !date(input.fromWeek)
  )
    return invalid()
  return result(
    await callShifts(
      `/groups/${input.groupId}/weeks/${input.week}/copy`,
      null,
      {
        method: "POST",
        body: { from_week: input.fromWeek },
        version: input.version,
      },
    ),
  )
}

export async function setTakesTrainees(input: {
  groupId: number
  volunteerId: number
  placeKind: "skiftleder" | "skjenker" | "kokk"
  takesTrainees: boolean
}): Promise<ActionResult> {
  if (
    !input ||
    !positive(input.groupId) ||
    !positive(input.volunteerId) ||
    !placeKindSchema.safeParse(input.placeKind).success ||
    typeof input.takesTrainees !== "boolean"
  )
    return invalid()
  return result(
    await callShifts(
      `/groups/${input.groupId}/volunteers/${input.volunteerId}/qualifications/${input.placeKind}/takes-trainees`,
      null,
      { method: "PUT", body: { takes_trainees: input.takesTrainees } },
    ),
  )
}

/** Moves someone to another place, or swaps them with the one person there. */
export async function movePlacement(input: {
  placementId: number
  placeId: number
  exchange: boolean
  override?: boolean
  version: number
}): Promise<ActionResult> {
  if (
    !input ||
    !validVersion(input.version) ||
    !positive(input.placementId) ||
    !positive(input.placeId) ||
    typeof input.exchange !== "boolean" ||
    (input.override !== undefined && typeof input.override !== "boolean")
  )
    return invalid()
  return result(
    await callShifts(`/placements/${input.placementId}/move`, null, {
      method: "POST",
      body: {
        place_id: input.placeId,
        exchange: input.exchange,
        override: input.override ?? false,
      },
      version: input.version,
    }),
  )
}

/** Plans only part of the shift for someone. Null: from the start, or to the end. */
export async function setPlacementTimes(input: {
  placementId: number
  arrivesAt: string | null
  leavesAt: string | null
  version: number
}): Promise<ActionResult> {
  if (
    !input ||
    !validVersion(input.version) ||
    !positive(input.placementId) ||
    (input.arrivesAt !== null && typeof input.arrivesAt !== "string") ||
    (input.leavesAt !== null && typeof input.leavesAt !== "string")
  )
    return invalid()
  return result(
    await callShifts(`/placements/${input.placementId}/times`, null, {
      method: "PUT",
      body: { arrives_at: input.arrivesAt, leaves_at: input.leavesAt },
      version: input.version,
    }),
  )
}

/** A week off agreed with the volunteer, or a note for the week. */
export async function setVolunteerWeek(input: {
  volunteerId: number
  week: string
  off?: boolean
  note?: string | null
}): Promise<ActionResult> {
  if (
    !input ||
    !positive(input.volunteerId) ||
    !date(input.week) ||
    (input.off !== undefined && typeof input.off !== "boolean") ||
    (input.note != null && typeof input.note !== "string")
  )
    return invalid()
  const body: Record<string, unknown> = {}
  if (input.off !== undefined) body.off = input.off
  if (input.note !== undefined) body.note = input.note
  return result(
    await callShifts(
      `/volunteers/${input.volunteerId}/weeks/${input.week}`,
      null,
      {
        method: "PUT",
        body,
      },
    ),
  )
}

/**
 * Starts training or approves a qualification on the group, without a verv:
 * Personal keeps qualifications apart from verv and penguin points.
 */
export async function setQualification(input: {
  groupId: number
  volunteerId: number
  placeKind: "skiftleder" | "skjenker" | "kokk"
  status: "in_training" | "approved"
}): Promise<ActionResult> {
  if (
    !input ||
    !positive(input.groupId) ||
    !positive(input.volunteerId) ||
    !placeKindSchema.safeParse(input.placeKind).success ||
    (input.status !== "in_training" && input.status !== "approved")
  )
    return invalid()
  return result(
    await callShifts(
      `/groups/${input.groupId}/volunteers/${input.volunteerId}/qualifications/${input.placeKind}`,
      null,
      { method: "PUT", body: { status: input.status } },
    ),
  )
}

/** Stops training or takes an approval away, on the group. */
export async function removeQualification(input: {
  groupId: number
  volunteerId: number
  placeKind: "skiftleder" | "skjenker" | "kokk"
}): Promise<ActionResult> {
  if (
    !input ||
    !positive(input.groupId) ||
    !positive(input.volunteerId) ||
    !placeKindSchema.safeParse(input.placeKind).success
  )
    return invalid()
  return result(
    await callShifts(
      `/groups/${input.groupId}/volunteers/${input.volunteerId}/qualifications/${input.placeKind}`,
      null,
      { method: "DELETE" },
    ),
  )
}
