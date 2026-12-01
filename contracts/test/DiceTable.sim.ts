import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm } from "hardhat";
import { expect } from "chai";
import {
  BUY_IN,
  Cfg,
  Phase,
  World,
  allTrueDice,
  cfg,
  createTable,
  deployAll,
  finalizePayment,
  joinStaked,
  matching,
  pendingDecryption,
  recordHCU,
  seatFree,
} from "./helpers";

// Small seeded PRNG so failures are reproducible.
function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const HCU_TX_LIMIT = 20_000_000
const HCU_DEPTH_LIMIT = 5_000_000

describe("DiceTable: simulated games and HCU budget", function () {
  this.timeout(600_000)
  let s: HardhatEthersSigner[]
  let w: World

  before(async function () {
    if (!fhevm.isMock) this.skip()
    s = await ethers.getSigners()
  })

  beforeEach(async function () {
    w = await deployAll()
  })

  async function playToEnd(id: bigint, c: Cfg, rand: () => number) {
    const bySeat = async (seat: number) => {
      const addr = (await w.game.getTable(id)).players[seat]
      return s.find((x) => x.address === addr)!
    }
    let challenges = 0
    for (let step = 0; step < 400; step++) {
      const t = await w.game.getTable(id)
      if (t.phase === BigInt(Phase.Finished)) break
      expect(t.phase).to.eq(Phase.Bidding)
      const me = await bySeat(Number(t.turn))
      const inPlay = Number(await w.game.totalDice(id))
      const prevQ = Number(t.bidQuantity)
      const prevF = Number(t.bidFace)
      const minFace = c.onesWild ? 2 : 1
      const canRaise = prevQ < inPlay || prevF < 6

      if (prevQ > 0 && (rand() < 0.35 || !canRaise)) {
        const dice = await allTrueDice(w, id)
        const truth = matching(dice, prevF, c.onesWild)
        const before = inPlay
        await (await w.game.connect(me).challenge(id)).wait()
        const d = await pendingDecryption(w, id)
        expect(d.revealed).to.eq(c.revealCount ? truth : truth >= prevQ ? 1 : 0)
        const r = await (await w.game.resolve(id, d.revealed, d.proof)).wait()
        const ev = r!.logs.map((l) => w.game.interface.parseLog(l)).find((e) => e?.name === "ChallengeResolved")!
        const stands = truth >= prevQ
        expect(Number(ev.args.loser)).to.eq(stands ? Number(t.turn) : Number(t.bidder))
        expect(Number(await w.game.totalDice(id))).to.eq(before - 1)
        challenges++
        continue
      }

      // Random legal raise.
      let q = prevQ === 0 ? 1 + Math.floor(rand() * Math.max(1, Math.floor(inPlay / 2))) : prevQ
      let f = minFace + Math.floor(rand() * (7 - minFace))
      if (prevQ > 0 && !(q > prevQ || (q === prevQ && f > prevF))) {
        if (prevF < 6 && rand() < 0.5) f = prevF + 1 + Math.floor(rand() * (6 - prevF))
        else q = Math.min(inPlay, prevQ + 1)
        if (!(q > prevQ || (q === prevQ && f > prevF))) f = 6
      }
      expect(await w.game.isValidRaise(c.onesWild, inPlay, prevQ, prevF, q, f)).to.eq(true)
      await (await w.game.connect(me).bid(id, q, f)).wait()
    }

    const end = await w.game.getTable(id)
    expect(end.phase).to.eq(Phase.Finished)
    expect(Number(end.activePlayers)).to.eq(1)
    const alive = end.players.filter((_, i) => end.dice[i] > 0n)
    expect(alive).to.deep.eq([end.winner])
    return challenges
  }

  for (let g = 0; g < 8; g++) {
    it(`random game #${g} plays to the end with every verdict matching the true dice`, async function () {
      const rand = mulberry32(1000 + g)
      const c = cfg({
        maxPlayers: 2 + Math.floor(rand() * 3),
        dicePerPlayer: 1 + Math.floor(rand() * 3),
        onesWild: rand() < 0.6,
        revealCount: rand() < 0.4,
      })
      const id = await createTable(w, s[0], c)
      await seatFree(w, id, s.slice(1, 1 + c.maxPlayers))
      const challenges = await playToEnd(id, c, rand)
      // Every challenge removes one die until a single player is left.
      expect(challenges).to.be.greaterThan(0)
    })
  }

  it("a staked 3-player game plays to the end", async function () {
    for (const p of [s[1], s[2], s[3]]) await (await w.faucet.connect(p).drip()).wait()
    const c = cfg({ buyIn: BUY_IN, maxPlayers: 3, dicePerPlayer: 2 })
    const id = await createTable(w, s[0], c)
    for (const p of [s[1], s[2], s[3]]) await joinStaked(w, id, p)
    expect((await finalizePayment(w, id)).allPaid).to.eq(true)
    await playToEnd(id, c, mulberry32(7))
  })

  describe("HCU budget, worst case 6 players x 5 dice", function () {
    it("start, challenge and resolve stay well inside the per-transaction limits", async function () {
      const c = cfg({ maxPlayers: 6, dicePerPlayer: 5 })
      const id = await createTable(w, s[0], c)
      await seatFree(w, id, s.slice(1, 6))
      const start = await (await w.game.connect(s[6]).joinFree(id)).wait()
      const startHCU = recordHCU("start.roll6x5", start!)

      await w.game.connect(s[1]).bid(id, 3, 4)
      const ch = await (await w.game.connect(s[2]).challenge(id)).wait()
      const chHCU = recordHCU("challenge.6x5.verdict.wild", ch!)

      const d = await pendingDecryption(w, id)
      const rs = await (await w.game.resolve(id, d.revealed, d.proof)).wait()
      const rsHCU = recordHCU("resolve.reroll29", rs!)

      for (const h of [startHCU, chHCU, rsHCU]) {
        expect(h.globalHCU).to.be.lessThan(HCU_TX_LIMIT * 0.6)
        expect(h.maxHCUDepth).to.be.lessThan(HCU_DEPTH_LIMIT * 0.2)
      }
    })

    it("small table costs for the README", async function () {
      const id = await createTable(w, s[0], cfg({ maxPlayers: 2, dicePerPlayer: 2 }))
      await w.game.connect(s[1]).joinFree(id)
      recordHCU("start.roll2x2", (await (await w.game.connect(s[2]).joinFree(id)).wait())!)
      recordHCU("bid", (await (await w.game.connect(s[1]).bid(id, 1, 3)).wait())!)
      recordHCU("challenge.2x2.verdict.wild", (await (await w.game.connect(s[2]).challenge(id)).wait())!)
      const d = await pendingDecryption(w, id)
      recordHCU("resolve.reroll3", (await (await w.game.resolve(id, d.revealed, d.proof)).wait())!)

      const exact = await createTable(w, s[0], cfg({ maxPlayers: 2, dicePerPlayer: 2, revealCount: true, onesWild: false }))
      await seatFree(w, exact, [s[1], s[2]])
      await w.game.connect(s[1]).bid(exact, 1, 3)
      recordHCU("challenge.2x2.count.noWild", (await (await w.game.connect(s[2]).challenge(exact)).wait())!)
    })
  })
})
