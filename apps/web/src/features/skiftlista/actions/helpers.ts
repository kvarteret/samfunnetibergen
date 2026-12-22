"use server"

import { z } from "zod"
import { callShifts } from "../server/personal"

const matches = z
  .array(
    z.object({ volunteer_id: z.number().int().positive(), name: z.string() }),
  )
  .max(1)

export async function findHelper(placeId: number, name: string) {
  if (
    !Number.isSafeInteger(placeId) ||
    placeId < 1 ||
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 200
  )
    return null
  const result = await callShifts(`/places/${placeId}/helpers`, matches, {
    method: "POST",
    body: { name: name.trim() },
  })
  return result.ok ? (result.data?.[0] ?? null) : null
}
