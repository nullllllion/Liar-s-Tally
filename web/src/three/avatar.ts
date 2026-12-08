// Each player gets a stable look derived from their wallet address. House bots are visibly robots.
import { mulberry32, seedFromAddress } from "./rng.ts"

export type HairStyle = "short" | "long" | "bun" | "mohawk" | "curly" | "bald"
export type Accessory = "none" | "glasses" | "cap" | "headphones"

export type Look = {
  robot: boolean
  skin: string
  hair: string
  hairStyle: HairStyle
  shirt: string
  accessory: Accessory
  metal: string
  eye: string
}

const SKIN = ["#f3cfb3", "#e7b48f", "#cf9670", "#b07650", "#8c5a3c", "#64402a"]
const HAIR = ["#1d1814", "#3b2618", "#6e4122", "#b98a4e", "#d9d3c7", "#8c2f1d", "#2b2b3a"]
const STYLES: HairStyle[] = ["short", "long", "bun", "mohawk", "curly", "bald", "short", "long"]
const SHIRTS = ["#2f5d8a", "#8a2f3c", "#2f7a55", "#6b4c9a", "#c2833a", "#3a3f47", "#1f6f78", "#9a5b2f"]
const ACCESSORIES: Accessory[] = ["none", "none", "glasses", "cap", "headphones", "none", "glasses"]
const METALS = ["#9aa7b4", "#c9a227", "#7f97ab", "#b08d6a"]
const EYES = ["#4de1ff", "#ff6b6b", "#9cff57", "#ffd24d"]

export function lookFor(address: string, robot: boolean): Look {
  const r = mulberry32(seedFromAddress(address))
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]
  return {
    robot,
    skin: pick(SKIN),
    hair: pick(HAIR),
    hairStyle: pick(STYLES),
    shirt: pick(SHIRTS),
    accessory: pick(ACCESSORIES),
    metal: pick(METALS),
    eye: pick(EYES),
  }
}
