// House-bot strategy. A bot only ever knows its own dice, exactly like a human player.
import { type Bid, countMatching, legalRaises } from "./rules.ts"

export type Decision = { kind: "bid"; bid: Bid } | { kind: "challenge" }

export type BotView = {
  myDice: number[] // faces 1..6
  diceInPlay: number // all dice on the table, mine included
  onesWild: boolean
  current: Bid | null // the bid to beat, null when opening a round
  level: "easy" | "normal"
  rand: () => number
}

/** P(X >= k) for X ~ Binomial(n, p). */
export function atLeast(k: number, n: number, p: number): number {
  if (k <= 0) return 1
  if (k > n) return 0
  let total = 0
  let coeff = 1 // C(n, i)
  for (let i = 0; i <= n; i++) {
    if (i >= k) total += coeff * p ** i * (1 - p) ** (n - i)
    coeff = (coeff * (n - i)) / (i + 1)
  }
  return Math.min(1, total)
}

/** Probability, from this player's point of view, that a bid is true. */
export function bidOdds(bid: Bid, v: Pick<BotView, "myDice" | "diceInPlay" | "onesWild">): number {
  const p = v.onesWild ? 1 / 3 : 1 / 6
  const unknown = v.diceInPlay - v.myDice.length
  return atLeast(bid.quantity - countMatching(v.myDice, bid.face, v.onesWild), unknown, p)
}

export function decide(v: BotView): Decision {
  const raises = legalRaises(v.onesWild, v.diceInPlay, v.current)
  if (v.current && raises.length === 0) return { kind: "challenge" }

  const threshold = v.level === "easy" ? 0.3 : 0.45
  if (v.current && bidOdds(v.current, v) < threshold) return { kind: "challenge" }

  // Consider only the cheapest raise per face, the way people bid.
  const cheapest = new Map<number, Bid>()
  for (const b of raises) if (!cheapest.has(b.face)) cheapest.set(b.face, b)
  const options = [...cheapest.values()]

  const bluffRate = v.level === "easy" ? 0.25 : 0.12
  if (v.rand() < bluffRate) return { kind: "bid", bid: options[Math.floor(v.rand() * options.length)] }

  let best = options[0]
  let bestScore = -1
  for (const b of options) {
    const score = bidOdds(b, v) + v.rand() * 0.05 // tiny noise so the bot is not fully predictable
    if (score > bestScore) {
      best = b
      bestScore = score
    }
  }
  // A raise this unlikely is worse than calling the current bid.
  if (v.current && bidOdds(best, v) < bidOdds(v.current, v) * 0.5) return { kind: "challenge" }
  return { kind: "bid", bid: best }
}
