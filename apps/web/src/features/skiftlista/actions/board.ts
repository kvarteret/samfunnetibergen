"use server"

import { cookies } from "next/headers"
import { z } from "zod"

import { type ActionResult, poolMemberSchema } from "../domain/types"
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
  return Number.isInteger(value) && value > 0
}

function invalid(): ActionResult {
  return { ok: false, code: "invalid_input", data: {} }
}

export async function placeVolunteer(input: {
  placeId: number
  volunteerId: number
  override: boolean
  version: number
}): Promise<ActionResult> {
  if (!positive(input.placeId) || !positive(input.volunteerId)) return invalid()
  return result(
    await callShifts(`/places/${input.placeId}/placements`, null, {
      method: "POST",
      body: { volunteer_id: input.volunteerId, override: input.override },
      version: input.version,
    }),
  )
}

export async function removePlacement(input: {
  placementId: number
  version: number
}): Promise<ActionResult> {
  if (!positive(input.placementId)) return invalid()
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
  if (!positive(input.shiftId)) return invalid()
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
  if (!positive(input.placeId)) return invalid()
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
  pairs: { placeId: number; volunteerId: number }[]
  version: number
}): Promise<ActionResult & { placed: number }> {
  let version: number | null = input.version
  let placed = 0
  for (const pair of input.pairs) {
    if (!positive(pair.placeId) || !positive(pair.volunteerId)) {
      return { ...invalid(), placed }
    }
    const answer: PersonalResult<unknown> = await callShifts(
      `/places/${pair.placeId}/placements`,
      null,
      {
        method: "POST",
        body: { volunteer_id: pair.volunteerId, override: false },
        version,
      },
    )
    if (!answer.ok) return { ...result(answer), placed }
    version = answer.version
    placed += 1
  }
  return { ok: true, version, placed }
}

export async function setWeekState(input: {
  groupId: number
  week: string
  publish: boolean
  version: number
}): Promise<ActionResult> {
  if (!positive(input.groupId) || !/^\d{4}-\d{2}-\d{2}$/.test(input.week)) {
    return invalid()
  }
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
  const day = /^\d{4}-\d{2}-\d{2}$/
  if (
    !positive(input.groupId) ||
    !day.test(input.week) ||
    !day.test(input.fromWeek)
  ) {
    return invalid()
  }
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
  if (!positive(input.groupId) || !positive(input.volunteerId)) return invalid()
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
  if (!positive(input.placementId) || !positive(input.placeId)) return invalid()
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
  if (!positive(input.placementId)) return invalid()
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
  if (!positive(input.volunteerId) || !/^\d{4}-\d{2}-\d{2}$/.test(input.week)) {
    return invalid()
  }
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
  // The week on screen when the person is approved now, else null.
  approvedInWeek: string | null
}): Promise<ActionResult> {
  if (!positive(input.groupId) || !positive(input.volunteerId)) return invalid()
  const path = `/groups/${input.groupId}/volunteers/${input.volunteerId}/qualifications/${input.placeKind}`
  const saved = result(
    await callShifts(path, null, {
      method: "PUT",
      body: { status: input.status },
    }),
  )
  if (
    !saved.ok ||
    input.status === "approved" ||
    !input.approvedInWeek ||
    !/^\d{4}-\d{2}-\d{2}$/.test(input.approvedInWeek)
  ) {
    return saved
  }
  // Still approved: the approval is on a group above, and training here changes
  // nothing. Take it away again and say where the approval is.
  const pool = await callShifts(
    `/groups/${input.groupId}/weeks/${input.approvedInWeek}/pool`,
    z.array(poolMemberSchema),
  )
  const member = pool.ok
    ? pool.data.find(m => m.volunteer_id === input.volunteerId)
    : undefined
  if (member?.qualifications[input.placeKind] !== "approved") {
    return saved
  }
  const undone = result(await callShifts(path, null, { method: "DELETE" }))
  return undone.ok
    ? { ok: false, code: "not_found", data: { kind: "Qualification" } }
    : undone
}

/** Stops training or takes an approval away, on the group. */
export async function removeQualification(input: {
  groupId: number
  volunteerId: number
  placeKind: "skiftleder" | "skjenker" | "kokk"
}): Promise<ActionResult> {
  if (!positive(input.groupId) || !positive(input.volunteerId)) return invalid()
  return result(
    await callShifts(
      `/groups/${input.groupId}/volunteers/${input.volunteerId}/qualifications/${input.placeKind}`,
      null,
      { method: "DELETE" },
    ),
  )
}

// Read by the page (app/[locale]/skiftlista/page.tsx); a "use server" file may only export
// async functions.
const LAST_BAR_COOKIE = "skiftlista_bar"

/** Remembers the bar the leader looked at, so the board opens on it next time. */
export async function rememberBar(groupId: number): Promise<void> {
  if (!positive(groupId)) return
  ;(await cookies()).set(LAST_BAR_COOKIE, String(groupId), {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    httpOnly: true,
  })
}
