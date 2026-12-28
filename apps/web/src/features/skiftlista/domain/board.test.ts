import { describe, expect, it } from "vitest"

import {
  buildGrid,
  chooseGroup,
  dayAnswer,
  daysElsewhere,
  filterPool,
  isoWeekNumber,
  mergeCourseWarnings,
  needsTrainingShift,
  osloInstant,
  osloTime,
  otherOptions,
  otherWantDays,
  parseWeek,
  placeFit,
  placementHas,
  placeSlots,
  rankByDay,
  rankPool,
  refreshSelection,
  shiftHas,
  shiftStatus,
  skjenkerPlaces,
  summarize,
  timeOnShift,
  trainingHasNoEffect,
  trainingRoles,
  uncoveredTimes,
  weekStart,
} from "./board"
import { poolView } from "./pool"
import {
  forgetAsk,
  placementAsk,
  resolveChoice,
  selectPlace,
  selectVolunteer,
  startMove,
} from "./selection"
import type { BoardShift, BoardWeek, PoolMember } from "./types"

function shift(
  id: number,
  title: string,
  startsAt: string,
  holders: string[][],
  warnings: BoardShift["warnings"] = [],
): BoardShift {
  return {
    shift_id: id,
    group_id: 7,
    title,
    venue: "Stjernesalen",
    starts_at: startsAt,
    ends_at: startsAt,
    cancelled: false,
    places: holders.map((names, i) => ({
      place_id: id * 10 + i,
      place_kind: i === 0 ? "skiftleder" : "skjenker",
      position: i + 1,
      placements: names.map((name, j) => ({
        placement_id: id * 100 + i * 10 + j,
        place_id: id * 10 + i,
        volunteer_id: j,
        name,
        arrives_at: null,
        leaves_at: null,
        absent: name.endsWith("(syk)"),
        absence_message: null,
        wish: null,
        warnings: [],
      })),
    })),
    requested_by: [],
    wish_counts: { want: 0, can: 0, cannot: 0, unanswered: 0 },
    warnings,
  }
}

const WEEK: BoardWeek = {
  group_id: 7,
  week_start: "2026-12-14",
  state: "draft",
  version: 3,
  changed_after_publish_at: null,
  shifts: [
    shift(2, "Kveldsskift", "2026-12-14T15:30:00Z", [["Ronja F."], []]),
    shift(1, "Dagskift", "2026-12-14T10:30:00Z", [["Clara S."], ["Tuva D."]]),
    shift(
      3,
      "Dagskift",
      "2026-12-15T10:30:00Z",
      [["Quint N."], ["Eira H. (syk)"]],
      [
        {
          code: "shift_uncovered",
          severity: "problem",
          data: { reason: "no_skiftleder" },
        },
      ],
    ),
  ],
}

function member(name: string, patch: Partial<PoolMember> = {}): PoolMember {
  return {
    volunteer_id: name.length,
    name,
    member_of: 7,
    qualifications: { skjenker: "approved" },
    shifts_this_week: 0,
    shifts_this_month: 0,
    minutes_this_week: 0,
    busy_days: [],
    answer_status: "done",
    wishes: {},
    week_off: false,
    week_note: null,
    trial: null,
    trains: [],
    approved_above: [],
    training: [],
    missing_courses: [],
    ...patch,
  }
}

describe("weeks", () => {
  it("finds the Monday and the ISO week number", () => {
    expect(weekStart("2026-12-17")).toBe("2026-12-14")
    expect(weekStart("2026-12-14")).toBe("2026-12-14")
    expect(isoWeekNumber("2026-12-14")).toBe(51)
    expect(isoWeekNumber("2027-01-04")).toBe(1)
    expect(isoWeekNumber("2026-12-28")).toBe(53)
  })

  it("reads the week from the search param, or uses this week", () => {
    expect(parseWeek("2026-12-17", "2026-12-06")).toBe("2026-12-14")
    expect(parseWeek("nonsense", "2026-12-06")).toBe("2026-11-30")
    expect(parseWeek(undefined, "2026-12-06")).toBe("2026-11-30")
    // Days that don't exist.
    expect(parseWeek("2026-13-45", "2026-12-06")).toBe("2026-11-30")
    expect(parseWeek("2027-02-30", "2026-12-06")).toBe("2026-11-30")
  })
})

describe("buildGrid", () => {
  it("puts shift titles in order of the time of day and leaves out an empty weekend", () => {
    const grid = buildGrid(WEEK)
    expect(grid.days).toEqual([
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
    ])
    expect(grid.rows.map(r => r.title)).toEqual(["Dagskift", "Kveldsskift"])
    expect(grid.rows[0].cells[1].map(s => s.shift_id)).toEqual([3])
  })
})

describe("buildGrid rows by time", () => {
  it("puts evening shifts in the evening row whatever they are called", () => {
    const week: BoardWeek = {
      ...WEEK,
      shifts: [
        shift(1, "Dagskift", "2026-12-14T10:30:00Z", [[]]),
        shift(2, "Kveldsskift", "2026-12-14T15:30:00Z", [[]]),
        shift(3, "Dagskift", "2026-12-15T10:30:00Z", [[]]),
        shift(4, "Kveld med quiz", "2026-12-15T15:30:00Z", [[]]),
        shift(5, "Kveldsskift", "2026-12-16T15:30:00Z", [[]]),
      ],
    }
    const grid = buildGrid(week)
    expect(grid.rows.map(r => r.title)).toEqual(["Dagskift", "Kveldsskift"])
    expect(grid.rows[1].cells[1].map(s => s.shift_id)).toEqual([4])
    // A day with only an evening shift has it in the evening row.
    expect(grid.rows[0].cells[2]).toEqual([])
    expect(grid.rows[1].cells[2].map(s => s.shift_id)).toEqual([5])
  })

  it("keeps start times within two hours in one row, like the pub at 19:30 and 20:30", () => {
    const week: BoardWeek = {
      ...WEEK,
      shifts: [
        shift(1, "Pub", "2026-12-17T18:30:00Z", [[]]),
        shift(2, "Pub", "2026-12-18T19:30:00Z", [[]]),
      ],
    }
    const grid = buildGrid(week)
    expect(grid.rows).toHaveLength(1)
    expect(grid.rows[0].title).toBe("Pub")
  })
})

describe("buildGrid lines", () => {
  it("lines up the skiftleder and each skjenker across the days", () => {
    const week: BoardWeek = {
      ...WEEK,
      shifts: [
        shift(1, "Pub", "2026-12-14T18:30:00Z", [["A"], ["B"]]),
        shift(2, "Pub", "2026-12-15T18:30:00Z", [[], [], []]),
      ],
    }
    const grid = buildGrid(week)
    expect(grid.rows[0].slots).toEqual([
      "skiftleder#0",
      "skjenker#0",
      "skjenker#1",
    ])
    expect(placeSlots(week.shifts[1])).toEqual([
      "skiftleder#0",
      "skjenker#0",
      "skjenker#1",
    ])
  })

  it("stacks as before when a day has two shifts in one row", () => {
    const week: BoardWeek = {
      ...WEEK,
      shifts: [
        shift(1, "Pub", "2026-12-14T18:30:00Z", [[]]),
        shift(2, "Pub", "2026-12-14T19:30:00Z", [[]]),
      ],
    }
    expect(buildGrid(week).rows[0].slots).toBeNull()
  })
})

describe("summarize", () => {
  it("counts problems, free places, answers and people on trial without a shift", () => {
    const pool = [
      member("Kari"),
      member("Nora", {
        answer_status: "not_answered",
        trial: { ends_on: "2026-12-25", has_trial_shift: false },
      }),
      member("Ylva", {
        member_of: 9,
        trial: { ends_on: "2026-12-25", has_trial_shift: false },
      }),
    ]
    const summary = summarize(WEEK, pool)
    expect(summary.problems).toBe(1)
    expect(summary.warnings).toBe(0)
    // The empty skjenker place and the place whose holder is off sick.
    expect(summary.free).toBe(2)
    // Not Ylva, who belongs to another bar.
    expect(summary.answered).toBe(1)
    expect(summary.trialWithoutShift.map(m => m.name)).toEqual(["Nora"])
  })
})

describe("shiftHas", () => {
  it("finds the shifts a counter counts", () => {
    const [evening, day, uncovered] = WEEK.shifts
    expect(shiftHas(uncovered, "problems")).toBe(true)
    expect(shiftHas(day, "problems")).toBe(false)
    expect(shiftHas(uncovered, "warnings")).toBe(false)
    // An empty place and a place whose holder is off sick are both free.
    expect(shiftHas(evening, "free")).toBe(true)
    expect(shiftHas(uncovered, "free")).toBe(true)
    expect(shiftHas(day, "free")).toBe(false)
    expect(shiftHas({ ...evening, cancelled: true }, "free")).toBe(false)
  })

  it("points at the person whose placement carries the warning", () => {
    const course = {
      code: "prerequisite_overridden",
      severity: "warning" as const,
      data: { course_id: 1 },
    }
    const [, day] = WEEK.shifts
    const [clara, tuva] = day.places.map(place => place.placements[0])
    const flagged = { ...tuva, warnings: [course] }
    expect(placementHas(flagged, "warnings")).toBe(true)
    expect(placementHas(flagged, "problems")).toBe(false)
    expect(placementHas(clara, "warnings")).toBe(false)
    expect(
      shiftHas(
        {
          ...day,
          places: [day.places[0], { ...day.places[1], placements: [flagged] }],
        },
        "warnings",
      ),
    ).toBe(true)
  })
})

describe("filterPool", () => {
  it("applies every chosen filter and the search", () => {
    const pool = [
      member("Kari", { shifts_this_week: 1 }),
      member("Even", { qualifications: { skiftleder: "approved" } }),
      member("Nora", {
        trial: { ends_on: "2026-12-25", has_trial_shift: false },
      }),
    ]
    expect(filterPool(pool, ["noShift"], "", 7).map(m => m.name)).toEqual([
      "Even",
      "Nora",
    ])
    expect(
      filterPool(pool, ["noShift", "skiftleder"], "", 7).map(m => m.name),
    ).toEqual(["Even"])
    expect(filterPool(pool, ["trial"], "", 7).map(m => m.name)).toEqual([
      "Nora",
    ])
    expect(filterPool(pool, [], "ev", 7).map(m => m.name)).toEqual(["Even"])
  })
})

describe("trainingRoles", () => {
  it("marks the trainee and the skiftleder-trener on an ordinary place", () => {
    const training = shift(9, "Kveldsskift", "2026-12-14T15:30:00Z", [
      ["Kari"],
      ["Even"],
    ])
    const kari = { ...training.places[0].placements[0], volunteer_id: 1 }
    const even = { ...training.places[1].placements[0], volunteer_id: 2 }
    training.places[0].placements = [kari]
    training.places[1].placements = [even]
    const pool = new Map([
      [
        kari.volunteer_id,
        member("Kari", {
          volunteer_id: kari.volunteer_id,
          qualifications: { skiftleder: "in_training" },
        }),
      ],
      [
        even.volunteer_id,
        member("Even", {
          volunteer_id: even.volunteer_id,
          qualifications: { skiftleder: "approved" },
          trains: ["skiftleder", "skjenker"],
        }),
      ],
    ])
    const roles = trainingRoles(training, pool)
    expect(roles.get(kari.placement_id)).toBe("trainee")
    expect(roles.get(even.placement_id)).toBe("skiftlederTrainer")
  })

  it("marks whoever trains a new member, and nobody when no one does", () => {
    const shiftWithNew = shift(8, "Dagskift", "2026-12-14T10:30:00Z", [
      ["Even"],
      ["Nora"],
    ])
    const even = { ...shiftWithNew.places[0].placements[0], volunteer_id: 3 }
    const nora = { ...shiftWithNew.places[1].placements[0], volunteer_id: 4 }
    shiftWithNew.places[0].placements = [even]
    shiftWithNew.places[1].placements = [nora]
    const pool = new Map([
      [
        even.volunteer_id,
        member("Even", {
          volunteer_id: even.volunteer_id,
          trains: ["skjenker"],
        }),
      ],
      [
        nora.volunteer_id,
        member("Nora", {
          volunteer_id: nora.volunteer_id,
          qualifications: { skjenker: "in_training" },
        }),
      ],
    ])
    expect(trainingRoles(shiftWithNew, pool).get(even.placement_id)).toBe(
      "trainer",
    )
    pool.set(
      even.volunteer_id,
      member("Even", { volunteer_id: even.volunteer_id, trains: [] }),
    )
    expect(trainingRoles(shiftWithNew, pool).has(even.placement_id)).toBe(false)
  })
})

describe("rankPool", () => {
  const names = (pool: PoolMember[]) => pool.map(m => m.name)

  it("puts trial and training people without a shift first when no place is chosen", () => {
    const pool = [
      member("Anna", { shifts_this_week: 1 }),
      member("Berit"),
      member("Nora", {
        trial: { ends_on: "2026-12-25", has_trial_shift: false },
      }),
      member("Sara", { qualifications: { skjenker: "in_training" } }),
    ]
    expect(names(rankPool(pool, null, 7))).toEqual([
      "Nora",
      "Sara",
      "Berit",
      "Anna",
    ])
    const fromElsewhere = member("Hedda", {
      member_of: 9,
      qualifications: { skjenker: "in_training" },
    })
    expect(names(rankPool([fromElsewhere, ...pool], null, 7)).at(-1)).toBe(
      "Hedda",
    )
  })

  it("ranks by the answer for the chosen shift, the qualified first", () => {
    const pool = [
      member("Anna", { wishes: { "21": "can" } }),
      member("Berit", { wishes: { "21": "want" }, shifts_this_week: 1 }),
      member("Cato", { wishes: { "21": "want" } }),
      member("Dina", { wishes: { "21": "cannot" } }),
      member("Even", { wishes: {} }),
      member("Fride", { wishes: { "21": "want" }, qualifications: {} }),
    ]
    const context = {
      shiftId: 21,
      kind: "skjenker" as const,
      trainedOnShift: [],
    }
    expect(names(rankPool(pool, context, 7))).toEqual([
      "Cato",
      "Berit",
      "Anna",
      "Even",
      "Dina",
      "Fride",
    ])
  })

  it("puts those already on the shift last, also when absent", () => {
    const pool = [
      member("Anna", { wishes: { "21": "can" } }),
      member("Bo", { wishes: { "21": "want" } }),
    ]
    const context = {
      shiftId: 21,
      kind: "skjenker" as const,
      trainedOnShift: [],
      onShift: [member("Bo").volunteer_id],
    }
    expect(names(rankPool(pool, context, 7))).toEqual(["Anna", "Bo"])
  })

  it("puts a trainee first only when someone on the shift trains them", () => {
    const pool = [
      member("Kari", { wishes: { "21": "want" } }),
      member("Nina", {
        wishes: { "21": "want" },
        qualifications: { skjenker: "in_training" },
      }),
    ]
    const without = {
      shiftId: 21,
      kind: "skjenker" as const,
      trainedOnShift: [],
    }
    expect(names(rankPool(pool, without, 7))).toEqual(["Kari", "Nina"])
    const withTrainer = { ...without, trainedOnShift: ["skjenker"] }
    expect(names(rankPool(pool, withTrainer, 7))).toEqual(["Nina", "Kari"])
  })
})

describe("needsTrainingShift", () => {
  it("keeps trial and training people without a shift at the top", () => {
    expect(
      needsTrainingShift(
        member("Nora", {
          trial: { ends_on: "2026-12-25", has_trial_shift: false },
        }),
        7,
      ),
    ).toBe(true)
    expect(
      needsTrainingShift(
        member("Nora", {
          trial: { ends_on: "2026-12-25", has_trial_shift: true },
        }),
        7,
      ),
    ).toBe(false)
    expect(
      needsTrainingShift(
        member("Sara", { qualifications: { skjenker: "in_training" } }),
        7,
      ),
    ).toBe(true)
    expect(
      needsTrainingShift(
        member("Sara", {
          qualifications: { skjenker: "in_training" },
          shifts_this_week: 1,
        }),
        7,
      ),
    ).toBe(false)
    expect(needsTrainingShift(member("Kari"), 7)).toBe(false)
  })

  it("leaves people from other bars to their own bar", () => {
    expect(
      needsTrainingShift(
        member("Hedda", {
          member_of: 9,
          qualifications: { skjenker: "in_training" },
        }),
        7,
      ),
    ).toBe(false)
    expect(
      needsTrainingShift(
        member("Ylva", {
          member_of: 9,
          trial: { ends_on: "2026-12-25", has_trial_shift: false },
        }),
        7,
      ),
    ).toBe(false)
  })
})

describe("rankPool and the bar's own people", () => {
  it("puts the bar's own people before people from other bars", () => {
    const pool = [
      member("Anna", { member_of: 9, wishes: { "21": "want" } }),
      member("Berit", { member_of: 7, wishes: { "21": "can" } }),
    ]
    expect(rankPool(pool, null, 7).map(m => m.name)).toEqual(["Berit", "Anna"])
    const context = {
      shiftId: 21,
      kind: "skjenker" as const,
      trainedOnShift: [],
    }
    expect(rankPool(pool, context, 7).map(m => m.name)).toEqual([
      "Berit",
      "Anna",
    ])
  })
})

describe("placeFit", () => {
  const day = shift(21, "Dagskift", "2026-12-14T10:30:00Z", [
    [],
    ["Sara H. (syk)"],
  ])
  const [skiftlederPlace, skjenkerPlace] = day.places

  it("is good for someone who wants it and may take the place", () => {
    const kari = member("Kari", { wishes: { "21": "want" } })
    expect(placeFit(kari, day, skjenkerPlace)).toEqual({
      answer: "want",
      notes: [],
      tone: "good",
      missingCourses: [],
    })
  })

  it("is poor when they said cannot, have the week off, or lack the qualification", () => {
    const kari = member("Kari", { wishes: { "21": "cannot" } })
    expect(placeFit(kari, day, skjenkerPlace).notes).toEqual(["cannot"])
    expect(placeFit(kari, day, skiftlederPlace).notes).toEqual([
      "cannot",
      "onlySkiftleder",
    ])
    const off = member("Ola", { week_off: true, wishes: { "21": "want" } })
    expect(placeFit(off, day, skjenkerPlace)).toMatchObject({
      answer: null,
      notes: ["weekOff"],
      tone: "poor",
    })
  })

  it("lets someone on trial take an ordinary place but not the skiftleder place", () => {
    const nora = member("Nora", {
      qualifications: {},
      trial: { ends_on: "2026-12-25", has_trial_shift: false },
    })
    expect(placeFit(nora, day, skjenkerPlace).tone).toBe("ok")
    expect(placeFit(nora, day, skiftlederPlace).notes).toEqual([
      "onlySkiftleder",
    ])
  })
})

describe("placeFit and courses", () => {
  const day = shift(21, "Dagskift", "2026-12-14T10:30:00Z", [[], []])
  const skjenkerPlace = day.places[1]

  it("says which course is missing; the leader confirms it when placing", () => {
    const missing = member("Eira", {
      wishes: { "21": "want" },
      missing_courses: [{ course_id: 1, name: "Brannkurs" }],
    })
    expect(placeFit(missing, day, skjenkerPlace)).toMatchObject({
      tone: "ok",
      missingCourses: ["Brannkurs"],
    })
  })
})

describe("rankByDay", () => {
  it("takes the best answer across the day's shifts", () => {
    const both = member("Ada", { wishes: { "1": "cannot", "2": "want" } })
    expect(dayAnswer(both, [1, 2])).toBe("want")
    expect(dayAnswer(both, [1])).toBe("cannot")
    expect(dayAnswer(both, [3])).toBeNull()
  })

  it("puts own people first, then want, can, no answer, cannot and week off", () => {
    const pool = [
      member("Off", { week_off: true, wishes: { "1": "want" } }),
      member("Cannot", { wishes: { "1": "cannot" } }),
      member("Silent"),
      member("Can", { wishes: { "2": "can" } }),
      member("Other bar", { member_of: 9, wishes: { "1": "want" } }),
      member("Want", { wishes: { "1": "want" } }),
    ]
    expect(rankByDay(pool, [1, 2], 7).map(m => m.name)).toEqual([
      "Want",
      "Can",
      "Silent",
      "Cannot",
      "Off",
      "Other bar",
    ])
  })
})

describe("the whole week in the pool", () => {
  // WEEK has shift 1 and 2 on Monday 14th and shift 3 on Tuesday 15th.
  const weekIds = [1, 2, 3]
  const onlyMonday = member("Ada", { wishes: { "1": "want" } })
  const alsoTuesday = member("Bo", { wishes: { "1": "want", "3": "want" } })

  it("counts the other shifts someone wants or can take", () => {
    expect(otherOptions(onlyMonday, weekIds, [1])).toBe(0)
    expect(otherOptions(alsoTuesday, weekIds, [1])).toBe(1)
    expect(otherWantDays(alsoTuesday, WEEK.shifts, [1])).toEqual(["2026-12-15"])
    // Another shift the same day is not another day.
    const bothMonday = member("Cy", { wishes: { "1": "want", "2": "want" } })
    expect(otherWantDays(bothMonday, WEEK.shifts, [1])).toEqual([])
    expect(otherWantDays(onlyMonday, WEEK.shifts, [1])).toEqual([])
  })

  it("puts whoever can only this shift first, and the engine's choice before all", () => {
    const context = {
      shiftId: 1,
      kind: "skjenker" as const,
      trainedOnShift: [],
      weekShiftIds: weekIds,
    }
    expect(
      rankPool([alsoTuesday, onlyMonday], context, 7).map(m => m.name),
    ).toEqual(["Ada", "Bo"])
    expect(
      rankPool([onlyMonday, alsoTuesday], { ...context, suggested: 2 }, 7).map(
        m => m.name,
      ),
    ).toEqual(["Bo", "Ada"])
  })

  it("puts whoever asked for the shift after publishing first", () => {
    const context = {
      shiftId: 1,
      kind: "skjenker" as const,
      trainedOnShift: [],
      weekShiftIds: weekIds,
      suggested: 3,
      requested: [2],
    }
    expect(
      rankPool([onlyMonday, alsoTuesday], context, 7).map(m => m.name),
    ).toEqual(["Bo", "Ada"])
  })

  it("does the same for a chosen day", () => {
    expect(
      rankByDay([alsoTuesday, onlyMonday], [1, 2], 7, weekIds).map(m => m.name),
    ).toEqual(["Ada", "Bo"])
  })
})

describe("mergeCourseWarnings", () => {
  it("gives one course warning per person, with every course", () => {
    const course = (id: number) => ({
      code: "prerequisite_overridden",
      severity: "problem" as const,
      data: { place_id: 1, volunteer_id: 9, course_id: id },
    })
    const alone = {
      code: "multiple_shifts_in_week",
      severity: "warning" as const,
      data: {},
    }
    const merged = mergeCourseWarnings([course(1), alone, course(2)])
    expect(merged.map(w => w.code)).toEqual([
      "prerequisite_overridden",
      "multiple_shifts_in_week",
    ])
    expect(merged[0].data.course_ids).toEqual([1, 2])
    expect(mergeCourseWarnings([alone])).toEqual([alone])
  })
})

describe("clock times on a shift", () => {
  it("turns Oslo time into an instant, in winter and summer", () => {
    expect(osloInstant("2027-01-15", "20:00")).toBe("2027-01-15T19:00:00.000Z")
    expect(osloInstant("2027-06-15", "20:00")).toBe("2027-06-15T18:00:00.000Z")
  })

  it("puts a time before the start after midnight", () => {
    const evening = { starts_at: "2027-01-15T19:00:00Z" }
    expect(timeOnShift(evening, "21:00")).toBe("2027-01-15T20:00:00.000Z")
    expect(timeOnShift(evening, "01:00")).toBe("2027-01-16T00:00:00.000Z")
    expect(timeOnShift(evening, "")).toBeNull()
  })
})

describe("chooseGroup", () => {
  const groups = [
    { group_id: 9, name: "Grøndahls", own: false },
    { group_id: 7, name: "Stjernesalen", own: true },
    { group_id: 10, name: "Halvtimen", own: false },
  ]
  it("opens on the asked bar, else the own bar, else the last used, else the first", () => {
    expect(chooseGroup(groups, 10, 9).group_id).toBe(10)
    expect(chooseGroup(groups, null, 9).group_id).toBe(7)
    const notOwn = groups.map(g => ({ ...g, own: false }))
    expect(chooseGroup(notOwn, null, 10).group_id).toBe(10)
    expect(chooseGroup(notOwn, null, null).group_id).toBe(9)
  })
})

describe("skjenkerPlaces", () => {
  const NOW = Date.parse("2026-12-14T09:00:00Z")
  const on = (...holders: string[][]) =>
    shift(5, "Dagskift", "2026-12-14T10:30:00Z", holders)

  it("goes from one skjenker to three beside the skiftleder", () => {
    expect(skjenkerPlaces(on(["Ronja F."], []), NOW)).toEqual({
      count: 1,
      addBlocked: null,
      remove: { blocked: "fewest" },
    })
    expect(skjenkerPlaces(on(["Ronja F."], [], [], []), NOW)).toEqual({
      count: 3,
      addBlocked: "full",
      remove: { placeId: 53 },
    })
  })

  it("shows a shift with more than the limit, and only lets it shrink", () => {
    expect(skjenkerPlaces(on([], [], [], [], []), NOW)).toEqual({
      count: 4,
      addBlocked: "full",
      remove: { placeId: 54 },
    })
  })

  it("takes away a free place, an empty one before an absent person's", () => {
    expect(skjenkerPlaces(on([], [], ["Tuva D."]), NOW)?.remove).toEqual({
      placeId: 51,
    })
    expect(skjenkerPlaces(on([], [], ["Eira H. (syk)"]), NOW)?.remove).toEqual({
      placeId: 51,
    })
    expect(
      skjenkerPlaces(on([], ["Eira H. (syk)"], ["Tuva D."]), NOW)?.remove,
    ).toEqual({ placeId: 51 })
  })

  it("says when every skjenker place is taken, also if the skiftleder's is free", () => {
    expect(
      skjenkerPlaces(on([], ["Clara S."], ["Tuva D."]), NOW)?.remove,
    ).toEqual({ blocked: "taken" })
  })

  it("keeps two places on a shift without a skiftleder", () => {
    const two = on([], [])
    two.places[0].place_kind = "skjenker"
    expect(skjenkerPlaces(two, NOW)?.remove).toEqual({ blocked: "fewest" })
  })

  it("is not for cancelled, finished or kitchen shifts", () => {
    expect(skjenkerPlaces({ ...on([], []), cancelled: true }, NOW)).toBeNull()
    const ended = on([], [])
    expect(skjenkerPlaces(ended, Date.parse(ended.ends_at))).toBeNull()
    const kitchen = on([], [])
    for (const place of kitchen.places) place.place_kind = "kokk"
    expect(skjenkerPlaces(kitchen, NOW)).toBeNull()
  })
})

describe("the nights the clocks change", () => {
  it.each([
    // Summer time starts at 02:00 on 28 March, and ends at 03:00 on 31 October.
    ["2027-03-27T19:00:00Z", "01:30", "2027-03-28T00:30:00.000Z"],
    ["2027-03-27T19:00:00Z", "03:30", "2027-03-28T01:30:00.000Z"],
    ["2027-10-30T18:00:00Z", "01:30", "2027-10-30T23:30:00.000Z"],
    ["2027-10-30T18:00:00Z", "03:30", "2027-10-31T02:30:00.000Z"],
  ])("on the shift from %s, %s is %s", (starts_at, hhmm, instant) => {
    expect(timeOnShift({ starts_at }, hhmm)).toBe(instant)
    expect(osloTime(instant)).toBe(hhmm)
  })
})

describe("the bar's own people and people from other bars", () => {
  const own = member("Kari", { answer_status: "not_answered" })
  const other = member("Ola N", {
    volunteer_id: 0,
    member_of: 8,
    answer_status: "not_answered",
    busy_days: ["2026-12-17", "2026-12-18"],
  })

  it("counts and filters answers for the bar's own people only", () => {
    const answered = member("Even", { answer_status: "done" })
    const summary = summarize(WEEK, [own, other, answered])
    expect([summary.answered, summary.ownPeople]).toEqual([1, 2])
    expect(filterPool([own, other, answered], ["notAnswered"], "", 7)).toEqual([
      own,
    ])
  })

  it("lists the days someone works in another bar", () => {
    // The helper gives the first one on a place volunteer id 0, like Ola.
    const here = shift(1, "Pub", "2026-12-17T19:00:00Z", [["Ola N"]])
    const sick = shift(1, "Pub", "2026-12-17T19:00:00Z", [["Ola N (syk)"]])
    expect(daysElsewhere(other, [])).toEqual(["2026-12-17", "2026-12-18"])
    expect(daysElsewhere(other, [here])).toEqual(["2026-12-18"])
    expect(daysElsewhere(other, [sick])).toEqual(["2026-12-17", "2026-12-18"])
  })
})

describe("uncoveredTimes", () => {
  const evening = {
    starts_at: "2027-01-15T19:00:00+00:00",
    ends_at: "2027-01-16T02:00:00+00:00",
  }
  const uncovered = (reason: string, starts_at: string, ends_at: string) =>
    uncoveredTimes(
      {
        code: "shift_uncovered",
        severity: "problem",
        data: { reason, starts_at, ends_at },
      },
      evening,
    )

  it.each(["nobody", "no_skiftleder"])("says when for part of it: %s", r => {
    expect(
      uncovered(r, "2027-01-15T19:00:00Z", "2027-01-15T20:30:00Z"),
    ).toEqual({ from: "20:00", to: "21:30" })
    expect(uncovered(r, evening.starts_at, "2027-01-16T02:00:00Z")).toBeNull()
  })

  it("always says when someone is alone", () => {
    expect(uncovered("alone", evening.starts_at, evening.ends_at)).toEqual({
      from: "20:00",
      to: "03:00",
    })
  })
})

describe("trainingHasNoEffect", () => {
  it("is for someone approved in a group above, whatever the bar has", () => {
    const both = member("Kari", { approved_above: ["skjenker"] })
    expect(trainingHasNoEffect(both, "skjenker")).toBe(true)
    expect(trainingHasNoEffect(both, "skiftleder")).toBe(false)
    // Approved on the bar only: training there counts.
    expect(trainingHasNoEffect(member("Ola"), "skjenker")).toBe(false)
  })
})

it("counts each Free Place once by kind, including an absent holder", () => {
  const gap = shift(4, "Pub", "2026-12-16T18:00:00Z", [[], ["Sara (syk)"], []])
  expect(shiftStatus(gap)).toEqual({
    state: "missing",
    missing: [
      ["skiftleder", 1],
      ["skjenker", 2],
    ],
  })
})

it("shows full after a confirmed replacement covers the last Free Place", () => {
  const covered = shift(4, "Pub", "2026-12-16T18:00:00Z", [
    ["Ada"],
    ["Sara (syk)", "Eva"],
  ])
  expect(shiftStatus(covered)).toEqual({ state: "full" })
})

it("omits staffing status for a cancelled Shift", () => {
  expect(shiftStatus({ ...WEEK.shifts[0], cancelled: true })).toBeNull()
})

it("does not claim full coverage during an uncovered period", () => {
  const partial = { ...WEEK.shifts[1], warnings: WEEK.shifts[2].warnings }
  expect(shiftStatus(partial)).toBeNull()
})

describe("refreshSelection", () => {
  const original = shift(4, "Pub", "2026-12-16T18:00:00Z", [
    ["Ada"],
    ["Sara (syk)"],
  ])
  const selected = {
    shiftId: original.shift_id,
    placeId: original.places[1].place_id,
    free: true,
  }

  it("drops a Free Place filled by another Planner", () => {
    const full = shift(4, "Pub", original.starts_at, [
      ["Ada"],
      ["Sara (syk)", "Eva"],
    ])
    expect(refreshSelection([full], selected)).toBeNull()
  })

  it("uses fresh Shift data when the Place is still Free", () => {
    const updated = shift(4, "Pub", original.starts_at, [["Ada"], [], []])
    const next = refreshSelection([updated], selected)
    expect(next?.shift).toBe(updated)
    expect(next?.place).toBe(updated.places[1])
  })

  it("drops removed Places and cancelled or missing Shifts", () => {
    expect(refreshSelection([{ ...original, places: [] }], selected)).toBeNull()
    expect(
      refreshSelection([{ ...original, cancelled: true }], selected),
    ).toBeNull()
    expect(refreshSelection([], selected)).toBeNull()
  })

  it("keeps the request list available on a full Shift", () => {
    const full = shift(4, "Pub", original.starts_at, [["Ada"]])
    const request = {
      shiftId: full.shift_id,
      placeId: full.places[0].place_id,
      free: false,
    }
    expect(refreshSelection([{ ...full }], request)?.place).toBe(full.places[0])
  })
})

describe("Board choice", () => {
  const original = {
    ...WEEK.shifts[0],
    requested_by: [9, 10],
    ask_revisions: { 9: "first", 10: "other" },
  }
  const place = selectPlace({ shift: original, place: original.places[1] })
  const volunteer = selectVolunteer([original], 9)
  const members = new Map([[9, member("Robin", { volunteer_id: 9 })]])
  it.each([place, volunteer])(
    "retains the original Ask for $kind first",
    choice => {
      const fresh = { ...original, ask_revisions: { 9: "new", 10: "other" } }
      const { current } = resolveChoice(choice, [fresh], members)
      expect(placementAsk(current, fresh, 9)).toMatchObject({
        stale: true,
        askRevision: "first",
      })
      expect(
        placementAsk(current, { ...fresh, requested_by: [] }, 9).stale,
      ).toBe(true)
    },
  )
  it("forgets only the refused Ask", () => {
    const next = forgetAsk(place, 9)
    const fresh = { ...original, requested_by: [] }
    expect(placementAsk(next, fresh, 9).fromAsk).toBe(false)
    expect(placementAsk(next, fresh, 10).stale).toBe(true)
  })
  it("retains an Ask arriving between clicks for the retry", () => {
    const manual = selectVolunteer([], 9)
    const { observed } = placementAsk(manual, original, 9)
    expect(
      placementAsk(observed, { ...original, requested_by: [] }, 9).stale,
    ).toBe(true)
  })
  it("requires the same Placement at its source on an active Shift", () => {
    const move = startMove(original.places[0].placements[0])
    expect(resolveChoice(move, [original], members).moving?.name).toBe(
      "Ronja F.",
    )
    expect(
      resolveChoice(move, [{ ...original, cancelled: true }], members).current,
    ).toBeNull()
    const moved = structuredClone(original)
    moved.places[1].placements = moved.places[0].placements
    moved.places[0].placements = []
    expect(resolveChoice(move, [moved], members).current).toBeNull()
  })
})

it("groups current Asks once ahead of published history, excluding assigned and unavailable historical Volunteers", () => {
  const shift = {
    ...WEEK.shifts[0],
    requested_by: [1],
    previous_wishes: [0, 1, 2, 3],
  }
  const pool = [
    member("Already assigned", { volunteer_id: 0 }),
    member("Robin", { volunteer_id: 1 }),
    member("Alex", { volunteer_id: 2 }),
    member("Away", { volunteer_id: 3, week_off: true }),
    member("Trial", {
      volunteer_id: 4,
      trial: { ends_on: "2026-12-21", has_trial_shift: false },
    }),
  ]
  const members = new Map(pool.map(m => [m.volunteer_id, m]))
  function groups(state: BoardWeek["state"]) {
    return poolView(
      { ...WEEK, state, shifts: [shift] },
      pool,
      members,
      { shift, place: shift.places[1] },
      [],
      { day: null, search: "", filters: [] },
    ).groups
  }
  const published = groups("published")
  expect(published.asks).toEqual([pool[1]])
  expect(published.history).toEqual([pool[2]])
  expect(published.needsShift).toEqual([pool[4]])
  expect(published.others).toHaveLength(2)
  expect(groups("draft").history).toEqual([])
})

it("ranks by the selected Shift before the header day, then restores the day", () => {
  const alex = member("Alex", { wishes: { 2: "want", 3: "cannot" } })
  const robin = member("Robin", { wishes: { 2: "cannot", 3: "want" } })
  const pool = [alex, robin]
  const members = new Map(pool.map(m => [m.volunteer_id, m]))
  const shift = WEEK.shifts[0]
  const controls = { day: "2026-12-15", filters: [], search: "" }
  const byDay = () =>
    poolView(WEEK, pool, members, null, [], controls).groups.others
  expect(byDay()).toEqual([robin, alex])
  expect(
    poolView(
      WEEK,
      pool,
      members,
      { shift, place: shift.places[1] },
      [],
      controls,
    ).groups.others,
  ).toEqual([alex, robin])
  expect(byDay()).toEqual([robin, alex])
})
