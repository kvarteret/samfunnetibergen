import "server-only"

import { z } from "zod"
import { chooseGroup } from "../domain/board"
import {
  type BoardWeek,
  groupSchema,
  type PoolMember,
  poolMemberSchema,
  type ShiftGroup,
  type Suggestion,
  suggestionSchema,
  weekSchema,
} from "../domain/types"
import { callShifts } from "./personal"

export type BoardLoad =
  | { status: "login-required" }
  | { status: "forbidden" }
  | { status: "no-groups" }
  | { status: "unavailable" }
  | {
      status: "ready"
      groups: ShiftGroup[]
      group: ShiftGroup
      week: BoardWeek
      pool: PoolMember[]
      suggestionRequest: Promise<Suggestion[] | null>
    }

function failure(code: string): BoardLoad {
  if (code === "login_required") return { status: "login-required" }
  if (code === "not_permitted") return { status: "forbidden" }
  return { status: "unavailable" }
}

// Stream this read separately. Only the current board consumes its result.
async function readSuggestions(base: string) {
  const result = await callShifts(
    `${base}/suggestions`,
    z.array(suggestionSchema),
  )
  return result.ok ? result.data : null
}

export async function loadBoard({
  groupId,
  lastUsed,
  week,
}: {
  groupId: number | null
  lastUsed: number | null
  week: string
}): Promise<BoardLoad> {
  const groups = await callShifts("/groups", z.array(groupSchema))
  if (!groups.ok) return failure(groups.code)
  if (groups.data.length === 0) return { status: "no-groups" }
  const group = chooseGroup(groups.data, groupId, lastUsed)
  const base = `/groups/${group.group_id}/weeks/${week}`

  const suggestionRequest = readSuggestions(base).catch(() => null)
  const [board, pool] = await Promise.all([
    callShifts(base, weekSchema),
    callShifts(`${base}/pool`, z.array(poolMemberSchema)),
  ])
  if (!board.ok) return failure(board.code)
  if (board.data.group_id !== group.group_id || board.data.week_start !== week)
    return { status: "unavailable" }
  if (!pool.ok) return failure(pool.code)
  return {
    status: "ready",
    groups: groups.data,
    group,
    week: board.data,
    pool: pool.data,
    suggestionRequest,
  }
}
