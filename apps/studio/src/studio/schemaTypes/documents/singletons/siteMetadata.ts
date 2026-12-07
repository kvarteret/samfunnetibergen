import { icons } from "@sanity/icons"
import { defineArrayMember, defineField, defineType } from "sanity"

export const siteMetadata = defineType({
  name: "siteMetadata",
  title: "Åpningstider",
  type: "document",
  icon: icons.clock,
  fields: [
    defineField({
      name: "vacationMode",
      title: "Feriemodus",
      description:
        'Når feriemodus er aktiv står åpningstidene som stengt i perioden. "Til" er datoen vi åpner igjen, og vanlige åpningstider brukes fra og med den datoen.',
      type: "object",
      fields: [
        defineField({
          name: "enabled",
          title: "FERIEMODUS aktiv",
          type: "boolean",
          initialValue: false,
        }),
        defineField({
          name: "from",
          title: "Fra",
          description: "Første dato feriemodus gjelder fra.",
          type: "date",
          hidden: ({ parent }) => parent?.enabled !== true,
          validation: rule =>
            rule.custom((value, context) => {
              const parent = context.parent as { enabled?: boolean } | undefined
              if (parent?.enabled === true && !value) {
                return "Velg datoen feriemodus starter"
              }
              return true
            }),
        }),
        defineField({
          name: "to",
          title: "Til (vi åpner igjen)",
          description:
            "Feriemodus gjelder frem til denne datoen. På selve datoen brukes vanlige åpningstider igjen.",
          type: "date",
          hidden: ({ parent }) => parent?.enabled !== true,
          validation: rule =>
            rule.custom((value, context) => {
              const parent = context.parent as
                | { enabled?: boolean; from?: string }
                | undefined
              if (parent?.enabled === true && !value) {
                return "Velg datoen vi åpner igjen"
              }
              if (value && parent?.from && value <= parent.from) {
                return "Til-datoen må være etter fra-datoen"
              }
              return true
            }),
        }),
      ],
      preview: {
        select: { enabled: "enabled", from: "from", to: "to" },
        prepare({ enabled, from, to }) {
          return {
            title: enabled ? "FERIEMODUS aktiv" : "Feriemodus av",
            subtitle: enabled
              ? `${from ?? "fra mangler"} til ${to ?? "til mangler"}`
              : "Vanlige åpningstider brukes",
          }
        },
      },
    }),
    defineField({
      name: "openingHours",
      title: "Ordinære åpningstider",
      description:
        "Generelle åpningstider. Vises på nettsiden og styrer Åpent/Stengt-status.",
      type: "openingHours",
    }),
    defineField({
      name: "bookableHours",
      title: "Huset kan bookes",
      description:
        "Tidsrom hvor huset kan bookes (bookingkontroll). Bookingskjemaet for rom og karaoke lar kun tider innenfor disse vinduene velges. Er feltet tomt brukes Ordinære åpningstider som fallback.",
      type: "openingHours",
      initialValue: {
        rows: [
          {
            _key: "bookable-man-tor",
            weekdays: [1, 2, 3, 4],
            status: "open",
            duration: { start: "12:00", end: "01:00" },
          },
          {
            _key: "bookable-fre",
            weekdays: [5],
            status: "open",
            duration: { start: "12:00", end: "23:00" },
          },
          {
            _key: "bookable-lor",
            weekdays: [6],
            status: "open",
            duration: { start: "19:00", end: "00:00" },
          },
          {
            _key: "bookable-son",
            weekdays: [7],
            status: "open",
            duration: { start: "16:30", end: "22:00" },
          },
        ],
      },
    }),
    defineField({
      name: "houseClosedDates",
      title: "Huset er stengt",
      description:
        "Datoer eller perioder der huset er stengt. Barer regnes som stengt, og rom og karaoke kan ikke bookes i perioden. Uten klokkeslett er hele dager stengt.",
      type: "array",
      of: [
        defineArrayMember({
          name: "houseClosedDate",
          title: "Stengt periode",
          type: "object",
          fields: [
            defineField({
              name: "date",
              title: "Fra dato",
              type: "date",
              validation: rule => rule.required(),
            }),
            defineField({
              name: "endDate",
              title: "Til og med dato",
              description: "La stå tom når bare én dag er stengt.",
              type: "date",
              validation: rule =>
                rule.custom((value, context) => {
                  const parent = context.parent as { date?: string } | undefined
                  if (value && parent?.date && value < parent.date) {
                    return "Til-datoen kan ikke være før fra-datoen"
                  }
                  return true
                }),
            }),
            defineField({
              name: "startTime",
              title: "Stengt fra klokken",
              description:
                "Første dag er stengt fra dette klokkeslettet, også etter midnatt. La stå tom for å stenge hele dagen.",
              type: "timeValue",
            }),
            defineField({
              name: "endTime",
              title: "Åpner igjen klokken",
              description:
                "Siste dag åpner igjen på dette klokkeslettet. La stå tom for å stenge resten av dagen.",
              type: "timeValue",
              validation: rule =>
                rule.custom((value, context) => {
                  const parent = context.parent as
                    | { date?: string; endDate?: string; startTime?: string }
                    | undefined
                  const isOneDay =
                    !parent?.endDate || parent.endDate === parent.date
                  if (
                    value &&
                    isOneDay &&
                    parent?.startTime &&
                    value <= parent.startTime
                  ) {
                    return "Klokkeslettet må være etter stengt fra-klokkeslettet"
                  }
                  return true
                }),
            }),
            defineField({
              name: "note",
              title: "Merknad",
              type: "string",
            }),
          ],
          preview: {
            select: {
              date: "date",
              endDate: "endDate",
              startTime: "startTime",
              endTime: "endTime",
              note: "note",
            },
            prepare({ date, endDate, startTime, endTime, note }) {
              const from = [date ?? "Dato mangler", startTime]
                .filter(Boolean)
                .join(" ")
              const to = [endDate && endDate !== date ? endDate : null, endTime]
                .filter(Boolean)
                .join(" ")
              return {
                title: to ? `${from} – ${to}` : from,
                subtitle: note ?? "Huset er stengt",
              }
            },
          },
        }),
      ],
    }),
  ],
  preview: {
    prepare() {
      return { title: "Åpningstider" }
    },
  },
})
