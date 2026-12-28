"use server"

import { z } from "zod"
import { groupSchema, weekSchema } from "../domain/types"
import { boardSessionKey, callShifts } from "../server/personal"

// Recovery must never follow the normal page's fallback to another Bar.
export async function checkWeek(session: string, group: number, start: string) {
  if (
    !Number.isSafeInteger(group) ||
    group <= 0 ||
    typeof start !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(start) ||
    session !== (await boardSessionKey())
  )
    return null
  const groups = await callShifts("/groups", z.array(groupSchema))
  if (!groups.ok || !groups.data.some(g => g.group_id === group)) return null
  const week = await callShifts(`/groups/${group}/weeks/${start}`, weekSchema)
  return week.ok &&
    week.data.group_id === group &&
    week.data.week_start === start
    ? week.data.version
    : null
}
