"use server"

import { getOsloDateString } from "@/lib/sanity/fetch/shared"
import { addDays, weekStart } from "../domain/board"
import { nextScheduledDay } from "../domain/phone"
import { weekSchema } from "../domain/types"
import { callShifts } from "../server/personal"

// Only invoked after the phone has exhausted this Week. Read one Week at
// a time so an earlier refusal or outage never skips a potentially open day.
export async function findNextDay(groupId: number, batch = 0) {
  if (
    !Number.isSafeInteger(groupId) ||
    groupId < 1 ||
    !Number.isSafeInteger(batch) ||
    batch < 0 ||
    batch > 5200
  )
    return { status: "unavailable" } as const
  const current = weekStart(getOsloDateString())
  for (let offset = 7; offset <= 28; offset += 7) {
    const week = addDays(current, 28 * batch + offset)
    const result = await callShifts(
      `/groups/${groupId}/weeks/${week}`,
      weekSchema,
    )
    if (
      !result.ok ||
      result.data.group_id !== groupId ||
      result.data.week_start !== week
    )
      return { status: "unavailable" } as const
    const day = nextScheduledDay(result.data.shifts, week)
    if (day) return { status: "found", day } as const
  }
  return { status: "empty" } as const
}
