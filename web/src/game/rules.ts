// Game rules shared by the UI, the bots and the tests. Mirrors DiceTable.isValidRaise exactly.

export type Bid = { quantity: number; face: number }

export function isValidRaise(onesWild: boolean, diceInPlay: number, prev: Bid | null, next: Bid): boolean {
  const minFace = onesWild ? 2 : 1
  if (next.face < minFace || next.face > 6 || next.quantity < 1 || next.quantity > diceInPlay) return false
  if (!prev || prev.quantity === 0) return true
  return next.quantity > prev.quantity || (next.quantity === prev.quantity && next.face > prev.face)
}

/** All legal raises, smallest first. Used for the bid ladder and by the bots. */
export function legalRaises(onesWild: boolean, diceInPlay: number, prev: Bid | null): Bid[] {
  const out: Bid[] = []
  const minFace = onesWild ? 2 : 1
  for (let q = 1; q <= diceInPlay; q++) {
    for (let f = minFace; f <= 6; f++) {
      const b = { quantity: q, face: f }
      if (isValidRaise(onesWild, diceInPlay, prev, b)) out.push(b)
    }
  }
  return out
}

export const countMatching = (dice: number[], face: number, onesWild: boolean) =>
  dice.filter((d) => d === face || (onesWild && d === 1)).length
