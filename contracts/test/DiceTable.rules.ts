import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm } from "hardhat";
import { expect } from "chai";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import {
  Phase,
  World,
  allTrueDice,
  cfg,
  createTable,
  deployAll,
  matching,
  resolvePending,
  seatFree,
  signerAt,
} from "./helpers";

describe("DiceTable: rules and flow", function () {
  let s: HardhatEthersSigner[]
  let w: World

  before(async function () {
    if (!fhevm.isMock) this.skip()
    s = await ethers.getSigners()
  })

  beforeEach(async function () {
    w = await deployAll()
  })

  describe("createTable", function () {
    const bad: [string, Parameters<typeof cfg>[0]][] = [
      ["1 player", { maxPlayers: 1 }],
      ["7 players", { maxPlayers: 7 }],
      ["0 dice", { dicePerPlayer: 0 }],
      ["6 dice", { dicePerPlayer: 6 }],
      ["timeout too short", { turnTimeout: 29 }],
      ["timeout too long", { turnTimeout: 86401 }],
    ]
    for (const [name, over] of bad) {
      it(`rejects ${name}`, async function () {
        await expect(w.game.createTable(cfg(over))).to.be.revertedWithCustomError(w.game, "InvalidConfig")
      })
    }

    it("rejects a staked table when no token is configured", async function () {
      const noToken = await (await ethers.getContractFactory("DiceTable")).deploy(ethers.ZeroAddress)
      await expect(noToken.createTable(cfg({ buyIn: 1n }))).to.be.revertedWithCustomError(noToken, "InvalidConfig")
    })

    it("creates an open table and emits its config", async function () {
      await expect(w.game.connect(s[1]).createTable(cfg())).to.emit(w.game, "TableCreated")
      const t = await w.game.getTable(1)
      expect(t.phase).to.eq(Phase.Open)
      expect(t.creator).to.eq(s[1].address)
    })

    it("unknown tables revert", async function () {
      await expect(w.game.joinFree(42)).to.be.revertedWithCustomError(w.game, "UnknownTable")
    })
  })

  describe("seating", function () {
    it("a full free table starts by itself and rolls round 1", async function () {
      const id = await createTable(w, s[0], cfg({ maxPlayers: 2, dicePerPlayer: 3 }))
      await w.game.connect(s[1]).joinFree(id)
      await expect(w.game.connect(s[2]).joinFree(id)).to.emit(w.game, "RoundStarted").withArgs(id, 1, 0)
      const t = await w.game.getTable(id)
      expect(t.phase).to.eq(Phase.Bidding)
      expect(t.dice.map(Number)).to.deep.eq([3, 3])
      expect(await w.game.totalDice(id)).to.eq(6)
    })

    it("cannot sit twice, cannot join a started table, cannot join a staked table for free", async function () {
      const id = await createTable(w, s[0], cfg({ maxPlayers: 3 }))
      await w.game.connect(s[1]).joinFree(id)
      await expect(w.game.connect(s[1]).joinFree(id)).to.be.revertedWithCustomError(w.game, "AlreadySeated")
      await seatFree(w, id, [s[2], s[3]])
      await expect(w.game.connect(s[4]).joinFree(id)).to.be.revertedWithCustomError(w.game, "WrongPhase")
      const staked = await createTable(w, s[0], cfg({ buyIn: 5n }))
      await expect(w.game.connect(s[1]).joinFree(staked)).to.be.revertedWithCustomError(w.game, "NotFreeTable")
    })

    it("start needs a seated caller and two players", async function () {
      const id = await createTable(w, s[0], cfg({ maxPlayers: 4 }))
      await w.game.connect(s[1]).joinFree(id)
      await expect(w.game.connect(s[2]).start(id)).to.be.revertedWithCustomError(w.game, "NotSeated")
      await expect(w.game.connect(s[1]).start(id)).to.be.revertedWithCustomError(w.game, "NotEnoughPlayers")
      await w.game.connect(s[2]).joinFree(id)
      await expect(w.game.connect(s[2]).start(id)).to.emit(w.game, "GameStarted").withArgs(id, 2)
    })

    it("leave keeps the seat map consistent", async function () {
      const id = await createTable(w, s[0], cfg({ maxPlayers: 4 }))
      await seatFree(w, id, [s[1], s[2], s[3]])
      await w.game.connect(s[1]).leave(id)
      const t = await w.game.getTable(id)
      expect(t.players).to.deep.eq([s[3].address, s[2].address])
      expect((await w.game.seatOf(id, s[3].address)).seat).to.eq(0)
      expect((await w.game.seatOf(id, s[1].address)).seated).to.eq(false)
      await expect(w.game.connect(s[1]).leave(id)).to.be.revertedWithCustomError(w.game, "NotSeated")
    })
  })

  describe("bidding", function () {
    it("isValidRaise follows the raise rules", async function () {
      const cases: [boolean, number, number, number, number, number, boolean][] = [
        // onesWild, diceInPlay, prevQ, prevF, q, f, expected
        [true, 10, 0, 0, 1, 2, true],
        [true, 10, 0, 0, 1, 1, false], // ones cannot be bid when wild
        [false, 10, 0, 0, 1, 1, true],
        [true, 10, 0, 0, 0, 3, false], // zero quantity
        [true, 10, 0, 0, 11, 3, false], // more than the dice in play
        [true, 10, 0, 0, 2, 7, false], // no face 7
        [true, 10, 3, 4, 3, 5, true], // same quantity, higher face
        [true, 10, 3, 4, 3, 4, false], // same bid
        [true, 10, 3, 4, 3, 3, false], // same quantity, lower face
        [true, 10, 3, 4, 4, 2, true], // higher quantity, any face
        [true, 10, 3, 6, 2, 6, false], // lower quantity
      ]
      for (const [wild, n, pq, pf, q, f, exp] of cases) {
        expect(await w.game.isValidRaise(wild, n, pq, pf, q, f), `${[wild, n, pq, pf, q, f]}`).to.eq(exp)
      }
    })

    it("enforces turn order and raises, and rotates the turn", async function () {
      const id = await createTable(w, s[0], cfg({ maxPlayers: 3 }))
      await seatFree(w, id, [s[1], s[2], s[3]])
      await expect(w.game.connect(s[2]).bid(id, 1, 3)).to.be.revertedWithCustomError(w.game, "NotYourTurn")
      await expect(w.game.connect(s[1]).bid(id, 1, 3)).to.emit(w.game, "BidPlaced").withArgs(id, 1, 0, 1, 3)
      await expect(w.game.connect(s[2]).bid(id, 1, 2)).to.be.revertedWithCustomError(w.game, "InvalidBid")
      await w.game.connect(s[2]).bid(id, 2, 2)
      await w.game.connect(s[3]).bid(id, 2, 6)
      const t = await w.game.getTable(id)
      expect([t.turn, t.bidder, t.bidQuantity, t.bidFace].map(Number)).to.deep.eq([0, 2, 2, 6])
    })

    it("cannot challenge before the first bid", async function () {
      const id = await createTable(w, s[0], cfg())
      await seatFree(w, id, [s[1], s[2]])
      await expect(w.game.connect(s[1]).challenge(id)).to.be.revertedWithCustomError(w.game, "NoBidToChallenge")
    })
  })

  describe("challenge settlement", function () {
    for (const revealCount of [false, true]) {
      for (const onesWild of [true, false]) {
        it(`loser is decided by the true count (revealCount=${revealCount}, onesWild=${onesWild})`, async function () {
          const id = await createTable(w, s[0], cfg({ maxPlayers: 3, dicePerPlayer: 3, revealCount, onesWild }))
          await seatFree(w, id, [s[1], s[2], s[3]])
          const dice = await allTrueDice(w, id)
          const face = 4
          const truth = matching(dice, face, onesWild)
          // Seat 0 bids exactly the truth plus one, so the bid fails, then seat 1 challenges.
          const quantity = Math.min(truth + 1, dice.length)
          await w.game.connect(s[1]).bid(id, quantity, face)
          await expect(w.game.connect(s[2]).challenge(id)).to.emit(w.game, "ChallengeMade")
          expect((await w.game.getTable(id)).phase).to.eq(Phase.Revealing)

          const stands = truth >= quantity
          const revealed = revealCount ? truth : stands ? 1 : 0
          const loser = stands ? 1 : 0
          const r = await resolvePending(w, id)
          const ev = r!.logs.map((l) => w.game.interface.parseLog(l)).find((e) => e?.name === "ChallengeResolved")!
          expect(ev.args.bidStands).to.eq(stands)
          expect(Number(ev.args.revealed)).to.eq(revealed)
          expect(Number(ev.args.loser)).to.eq(loser)

          const t = await w.game.getTable(id)
          expect(Number(t.dice[loser])).to.eq(2)
          expect(t.round).to.eq(2)
          expect(Number(t.turn)).to.eq(loser) // the loser opens the next round
        })
      }
    }

    it("a 1-die heads-up game ends after one challenge and names the winner", async function () {
      const id = await createTable(w, s[0], cfg({ dicePerPlayer: 1 }))
      await seatFree(w, id, [s[1], s[2]])
      const dice = await allTrueDice(w, id)
      await w.game.connect(s[1]).bid(id, 2, 6)
      await w.game.connect(s[2]).challenge(id)
      const stands = matching(dice, 6, true) >= 2
      await resolvePending(w, id)
      const t = await w.game.getTable(id)
      expect(t.phase).to.eq(Phase.Finished)
      expect(t.winner).to.eq(stands ? s[1].address : s[2].address)
    })
  })

  describe("timeouts", function () {
    it("claimTimeout only after the deadline, then eliminates the absent player and re-rolls", async function () {
      const id = await createTable(w, s[0], cfg({ maxPlayers: 3, turnTimeout: 60 }))
      await seatFree(w, id, [s[1], s[2], s[3]])
      await expect(w.game.claimTimeout(id)).to.be.revertedWithCustomError(w.game, "DeadlineNotReached")
      await time.increase(61)
      await expect(w.game.connect(s[9]).claimTimeout(id))
        .to.emit(w.game, "PlayerEliminated")
        .withArgs(id, s[1].address, 0)
      const t = await w.game.getTable(id)
      expect(t.dice.map(Number)).to.deep.eq([0, 2, 2])
      expect(Number(t.activePlayers)).to.eq(2)
      expect(t.round).to.eq(2)
      expect(Number(t.turn)).to.eq(1)
    })

    it("a timeout in a heads-up game ends it", async function () {
      const id = await createTable(w, s[0], cfg({ turnTimeout: 30 }))
      await seatFree(w, id, [s[1], s[2]])
      await w.game.connect(s[1]).bid(id, 1, 2)
      await time.increase(31)
      await w.game.claimTimeout(id)
      const t = await w.game.getTable(id)
      expect(t.phase).to.eq(Phase.Finished)
      expect(t.winner).to.eq(s[1].address)
    })

    it("eliminated seats are skipped in turn order", async function () {
      const id = await createTable(w, s[0], cfg({ maxPlayers: 3, turnTimeout: 30 }))
      await seatFree(w, id, [s[1], s[2], s[3]])
      await time.increase(31)
      await w.game.claimTimeout(id) // seat 0 out, seat 1 opens round 2
      const p1 = await signerAt(id, w, 1, s)
      await w.game.connect(p1).bid(id, 1, 3)
      expect(Number((await w.game.getTable(id)).turn)).to.eq(2)
      const p2 = await signerAt(id, w, 2, s)
      await w.game.connect(p2).bid(id, 2, 3)
      expect(Number((await w.game.getTable(id)).turn)).to.eq(1)
    })
  })
})
