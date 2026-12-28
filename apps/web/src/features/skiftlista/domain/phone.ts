import { addDays, type BoardGrid, osloDay, shiftStatus } from "./board"
import type { BoardShift } from "./types"

export function searchWindow(start: string, batch: number) {
  const count = 4
  const weeks = Array.from({ length: count }, (_, i) =>
    addDays(start, 7 * (count * batch + i + 1)),
  )
  return { weeks, through: addDays(weeks[weeks.length - 1], 6) }
}

export function weekDays(start: string) {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i))
}

export function nextScheduledDay(shifts: BoardShift[], from: string) {
  return (
    shifts
      .filter(s => !s.cancelled)
      .map(s => osloDay(s.starts_at))
      .filter(day => day >= from)
      .sort()[0] ?? null
  )
}

export function dayMark(shifts: BoardShift[], day: string) {
  const open = shifts.filter(s => !s.cancelled && osloDay(s.starts_at) === day)
  if (!open.length) return "none"
  if (open.some(s => shiftStatus(s)?.state !== "full")) return "missing"
  return open.some(s => s.requested_by.length) ? "asking" : "full"
}

// Project the existing board onto one day, including closed weekend dates.
export function dayGrid(grid: BoardGrid, day: string): BoardGrid {
  const i = grid.days.indexOf(day)
  return {
    days: [day],
    rows: grid.rows.flatMap(row =>
      row.cells[i]?.length
        ? [{ title: row.title, cells: [row.cells[i]], slots: null }]
        : [],
    ),
  }
}
