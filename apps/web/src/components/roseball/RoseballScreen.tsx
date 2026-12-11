"use client"

import { useTranslations } from "next-intl"
import { type CSSProperties, useMemo, useState } from "react"

import {
  type PartyMascot,
  type PartySettings,
  partyMascots,
} from "@/lib/party-mode"
import { SINGLE_SCREEN_ROOM_PATH } from "@/lib/single-screen"
import { PartyCritters, specFor } from "../party/PartyMode"
import { usePlayground } from "../party/playground"

// Roseball: the whole site as one screen, with no text but its name. Every
// visitor first picks a pingvin, pinnsvin, stinkdyr or grevling, then steers it around the
// screen together with everyone else who is here, through the same lekeplass
// server partymodus uses ("Spill med andre").
export function RoseballScreen() {
  const [mascot, setMascot] = useState<PartyMascot | null>(null)
  if (!mascot) return <AnimalPicker onPick={setMascot} />
  return <Playground mascot={mascot} />
}

function useAnimalName() {
  const t = useTranslations("Roseball")
  const names: Record<PartyMascot, string> = {
    pingvin: t("penguin"),
    pinnsvin: t("hedgehog"),
    stinkdyr: t("skunk"),
    grevling: t("badger"),
  }
  return (mascot: PartyMascot) => names[mascot]
}

function AnimalPicker({ onPick }: { onPick: (mascot: PartyMascot) => void }) {
  const t = useTranslations("Roseball")
  const animalName = useAnimalName()
  return (
    <main className="paper-surface flex h-dvh flex-col items-center justify-center gap-10 overflow-hidden px-6 text-center">
      <h1 className="text-[clamp(3rem,12vw,8rem)] leading-none">
        {t("title")}
      </h1>
      <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-stretch sm:justify-center sm:gap-6">
        {partyMascots.map(candidate => {
          const spec = specFor(candidate)
          const name = animalName(candidate)
          return (
            <button
              aria-label={t("pickAs", { animal: name })}
              className="group flex w-32 flex-col items-center rounded-2xl border-2 border-foreground/15 bg-background/80 p-3 sm:w-48 sm:p-6 transition hover:-translate-y-1 hover:border-primary focus-visible:border-primary focus-visible:outline-none sm:w-52"
              key={candidate}
              onClick={() => onPick(candidate)}
              type="button"
            >
              <span
                aria-hidden
                className="flex h-24 items-end justify-center transition group-hover:scale-110 sm:h-32"
              >
                <span
                  className="block h-[calc(var(--h)*2.2px)] w-[calc(var(--w)*2.2px)] sm:h-[calc(var(--h)*3.2px)] sm:w-[calc(var(--w)*3.2px)]"
                  style={
                    { "--w": spec.width, "--h": spec.height } as CSSProperties
                  }
                >
                  {spec.sprite}
                </span>
              </span>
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

function Playground({ mascot }: { mascot: PartyMascot }) {
  const t = useTranslations("Roseball")
  const settings = useMemo<PartySettings>(
    () => ({ enabled: true, leash: false, control: mascot, multiplayer: true }),
    [mascot],
  )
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
      <div className="absolute inset-x-0 top-[18%] flex flex-col items-center px-6 text-center">
        <h1 className="text-[clamp(3.5rem,14vw,11rem)] leading-none">
          {t("title")}
        </h1>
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
