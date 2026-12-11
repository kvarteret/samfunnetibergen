"use client"

import { useTranslations } from "next-intl"
import { useMemo, useState } from "react"

import {
  type PartyMascot,
  type PartySettings,
  partyMascots,
} from "@/lib/party-mode"
import { SINGLE_SCREEN_ROOM_PATH } from "@/lib/single-screen"
import { PartyCritters, specFor } from "../party/PartyMode"
import { usePlayground, usePlaygroundReady } from "../party/playground"

// Roseball: the whole site as one screen. Every visitor first picks a
// pingvin or pinnsvin, then steers it around the screen together with
// everyone else who is here, through the same lekeplass server partymodus
// uses ("Spill med andre").
export function RoseballScreen() {
  const [mascot, setMascot] = useState<PartyMascot | null>(null)
  if (!mascot) return <AnimalPicker onPick={setMascot} />
  return <Playground mascot={mascot} onSwitch={() => setMascot(null)} />
}

function useAnimalName() {
  const t = useTranslations("Roseball")
  return (mascot: PartyMascot) =>
    mascot === "pingvin" ? t("penguin") : t("hedgehog")
}

function AnimalPicker({ onPick }: { onPick: (mascot: PartyMascot) => void }) {
  const t = useTranslations("Roseball")
  const animalName = useAnimalName()
  return (
    <main className="paper-surface flex h-dvh flex-col items-center justify-center gap-10 overflow-hidden px-6 text-center">
      <div className="flex flex-col gap-3">
        <p className="font-mono text-muted-foreground text-sm uppercase tracking-widest">
          {t("title")}
        </p>
        <h1 className="text-4xl sm:text-6xl">{t("pickTitle")}</h1>
        <p className="mx-auto max-w-md text-muted-foreground">
          {t("pickIntro")}
        </p>
      </div>
      <div className="flex flex-wrap items-stretch justify-center gap-6">
        {partyMascots.map(candidate => {
          const spec = specFor(candidate)
          const name = animalName(candidate)
          return (
            <button
              aria-label={t("pickAs", { animal: name })}
              className="group flex w-44 flex-col items-center gap-4 rounded-2xl border-2 border-foreground/15 bg-background/80 p-6 transition hover:-translate-y-1 hover:border-primary focus-visible:border-primary focus-visible:outline-none sm:w-52"
              key={candidate}
              onClick={() => onPick(candidate)}
              type="button"
            >
              <span
                aria-hidden
                className="flex h-32 items-end justify-center transition group-hover:scale-110"
              >
                <span
                  className="block"
                  style={{ width: spec.width * 3.2, height: spec.height * 3.2 }}
                >
                  {spec.sprite}
                </span>
              </span>
              <span className="font-heading text-2xl">{name}</span>
            </button>
          )
        })}
      </div>
    </main>
  )
}

// Ledges to hop between, as fractions of the screen. They render the same
// for everyone, so positions shared against them line up across screens.
const LEDGES = [
  { left: 6, top: 70, width: 18 },
  { left: 76, top: 66, width: 18 },
  { left: 30, top: 80, width: 14 },
  { left: 58, top: 82, width: 12 },
  { left: 12, top: 44, width: 12 },
  { left: 80, top: 40, width: 12 },
]

function Playground({
  mascot,
  onSwitch,
}: {
  mascot: PartyMascot
  onSwitch: () => void
}) {
  const t = useTranslations("Roseball")
  const settings = useMemo<PartySettings>(
    () => ({ enabled: true, leash: false, control: mascot, multiplayer: true }),
    [mascot],
  )
  const online = usePlaygroundReady(true)
  const { players, playground } = usePlayground(true, SINGLE_SCREEN_ROOM_PATH)

  return (
    <main className="paper-surface relative h-dvh overflow-hidden">
      <ul aria-hidden className="pointer-events-none absolute inset-0">
        {LEDGES.map(ledge => (
          <li
            className="absolute h-3 rounded-full bg-primary/70 shadow-sm"
            key={`${ledge.left}-${ledge.top}`}
            style={{
              left: `${ledge.left}%`,
              top: `${ledge.top}%`,
              width: `${ledge.width}%`,
            }}
          />
        ))}
      </ul>
      <div className="absolute inset-x-0 top-[18%] flex flex-col items-center gap-4 px-6 text-center">
        <h1 className="text-[clamp(3.5rem,14vw,11rem)] leading-none">
          {t("title")}
        </h1>
        <p className="font-mono text-muted-foreground text-sm uppercase tracking-widest">
          {t("subtitle")}
        </p>
      </div>
      <div className="absolute top-3 right-4 left-4 flex items-start justify-between gap-4 text-muted-foreground text-xs">
        <div className="flex items-center gap-3">
          <button
            className="whitespace-nowrap rounded-full border border-foreground/20 bg-background/80 px-3 py-1 transition hover:border-primary hover:text-foreground"
            onClick={onSwitch}
            type="button"
          >
            {t("switchAnimal")}
          </button>
          <span aria-live="polite" className="font-mono">
            {online ? t("online", { count: players.length }) : t("offline")}
          </span>
        </div>
        <span className="hidden max-w-xs text-right sm:block">
          {t("controlsHint")}
        </span>
      </div>
      <PartyCritters
        ambient={false}
        players={players}
        playground={playground}
        settings={settings}
      />
    </main>
  )
}
