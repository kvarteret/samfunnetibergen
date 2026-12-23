"use server"

import { z } from "zod"
import { callShifts, type PersonalResult } from "../server/personal"

const id = z.number().int().positive().safe()
const number = id.max(32767).nullable()
const weekday = z.number().int().min(0).max(6)
const schedule = z.array(
  z.object({
    template_id: id,
    active: z.boolean(),
    weekday,
    title: z.string(),
    start_time: z.string(),
    end_time: z.string(),
    shift_number: number,
    number_override: number,
  }),
)
const update = z
  .object({
    template_id: id,
    number,
    expected: number,
    expected_weekday: weekday,
  })
  .strict()

function response(result: PersonalResult<z.infer<typeof schedule>>) {
  if (result.ok)
    return result.data?.filter(t => t.active) ?? ("unavailable" as const)
  if (result.status === 401) return "login" as const
  if (result.status === 403) return "denied" as const
  if (result.code === "invalid_input") {
    if (result.data.field === "expected") return "stale" as const
    if (result.data.field === "shift_number") return "duplicate" as const
  }
  return "unavailable" as const
}

export async function loadNumbers(group: number) {
  if (!id.safeParse(group).success) return "invalid" as const
  const result = await callShifts(`/groups/${group}/templates`, schedule)
  return response(result)
}

export async function saveNumber(group: number, input: z.infer<typeof update>) {
  const parsed = update.safeParse(input)
  if (!id.safeParse(group).success || !parsed.success) return "invalid" as const
  const { template_id, ...body } = parsed.data
  const result = await callShifts(
    `/groups/${group}/templates/${template_id}/number`,
    schedule,
    { method: "PUT", body },
  )
  return response(result)
}
