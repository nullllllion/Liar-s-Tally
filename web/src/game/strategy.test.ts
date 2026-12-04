import { test } from "node:test"
import assert from "node:assert/strict"
import { isValidRaise, legalRaises, countMatching } from "./rules.ts"
import { atLeast, bidOdds, decide } from "./strategy.ts"

const fixed = (x: number) => () => x

test("raise rules match the contract", () => {
  assert.equal(isValidRaise(true, 10, null, { quantity: 1, face: 2 }), true)
  assert.equal(isValidRaise(true, 10, null, { quantity: 1, face: 1 }), false)
  assert.equal(isValidRaise(false, 10, null, { quantity: 1, face: 1 }), true)
  assert.equal(isValidRaise(true, 10, { quantity: 3, face: 4 }, { quantity: 3, face: 5 }), true)
  assert.equal(isValidRaise(true, 10, { quantity: 3, face: 4 }, { quantity: 3, face: 4 }), false)
  assert.equal(isValidRaise(true, 10, { quantity: 3, face: 4 }, { quantity: 4, face: 2 }), true)
  assert.equal(isValidRaise(true, 4, null, { quantity: 5, face: 3 }), false)
})

test("legal raises are complete and ordered", () => {
  const all = legalRaises(true, 2, null)
  assert.equal(all.length, 10) // 2 quantities x 5 faces
  assert.deepEqual(all[0], { quantity: 1, face: 2 })
  assert.deepEqual(legalRaises(true, 2, { quantity: 2, face: 6 }), [])
})

test("countMatching handles wild ones", () => {
  assert.equal(countMatching([1, 3, 3, 6], 3, true), 3)
  assert.equal(countMatching([1, 3, 3, 6], 3, false), 2)
})

test("binomial tail is correct", () => {
  assert.equal(atLeast(0, 5, 0.3), 1)
  assert.equal(atLeast(6, 5, 0.3), 0)
  assert.ok(Math.abs(atLeast(1, 2, 0.5) - 0.75) < 1e-12)
  assert.ok(Math.abs(atLeast(2, 3, 1 / 3) - 7 / 27) < 1e-12)
})

test("bid odds use only the bot's own dice", () => {
  const v = { myDice: [4, 4], diceInPlay: 4, onesWild: false }
  assert.equal(bidOdds({ quantity: 2, face: 4 }, v), 1)
  assert.ok(bidOdds({ quantity: 4, face: 4 }, v) < 0.05)
})

test("the bot challenges an impossible bid and never bids illegally", () => {
  const base = { myDice: [2, 3], diceInPlay: 4, onesWild: true, level: "normal" as const }
  assert.deepEqual(decide({ ...base, current: { quantity: 4, face: 6 }, rand: fixed(0.9) }), { kind: "challenge" })
  for (let i = 0; i < 200; i++) {
    let seed = i
    const rand = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280)
    const current = { quantity: 1, face: 2 }
    const d = decide({ ...base, current, rand })
    if (d.kind === "bid") assert.equal(isValidRaise(true, 4, current, d.bid), true)
  }
})

test("opening a round always produces a bid", () => {
  const d = decide({ myDice: [5], diceInPlay: 2, onesWild: true, current: null, level: "easy", rand: fixed(0.5) })
  assert.equal(d.kind, "bid")
})
