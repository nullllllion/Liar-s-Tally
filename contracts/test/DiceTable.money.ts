import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm } from "hardhat";
import { expect } from "chai";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import {
  BUY_IN,
  DRIP,
  Phase,
  World,
  balanceOf,
  cfg,
  createTable,
  deployAll,
  finalizePayment,
  joinAsOperator,
  joinStaked,
  recordHCU,
  resolvePending,
} from "./helpers";

describe("DiceTable: ERC-7984 money", function () {
  let s: HardhatEthersSigner[]
  let w: World

  before(async function () {
    if (!fhevm.isMock) this.skip()
    s = await ethers.getSigners()
  })

  beforeEach(async function () {
    w = await deployAll()
    for (const p of [s[1], s[2], s[3]]) await (await w.faucet.connect(p).drip()).wait()
  })

  describe("faucet", function () {
    it("one drip gives confidential test tokens, then a cooldown applies", async function () {
      expect(await balanceOf(w, s[1])).to.eq(DRIP)
      await expect(w.faucet.connect(s[1]).drip()).to.be.revertedWithCustomError(w.faucet, "CoolingDown")
      await time.increase(3601)
      await w.faucet.connect(s[1]).drip()
      expect(await balanceOf(w, s[1])).to.eq(2n * DRIP)
    })
  })

  describe("staked game", function () {
    it("exact buy-ins: payment check passes, the winner receives the whole pot", async function () {
      const id = await createTable(w, s[0], cfg({ buyIn: BUY_IN, dicePerPlayer: 1 }))
      recordHCU("join.transferAndCall", (await joinStaked(w, id, s[1]))!)
      const last = await joinStaked(w, id, s[2]) // fills the table, which requests the payment check
      recordHCU("join.transferAndCall.fills+paymentCheck", last!)
      expect((await w.game.getTable(id)).phase).to.eq(Phase.PaymentCheck)
      expect(await balanceOf(w, s[1])).to.eq(DRIP - BUY_IN)

      const { allPaid, receipt } = await finalizePayment(w, id)
      expect(allPaid).to.eq(true)
      recordHCU("finalizePayment.true.roll2x1", receipt!)
      expect((await w.game.getTable(id)).phase).to.eq(Phase.Bidding)

      await w.game.connect(s[1]).bid(id, 1, 2)
      await w.game.connect(s[2]).challenge(id)
      await resolvePending(w, id)
      const t = await w.game.getTable(id)
      expect(t.phase).to.eq(Phase.Finished)
      const [winner, loser] = t.winner === s[1].address ? [s[1], s[2]] : [s[2], s[1]]
      expect(await balanceOf(w, winner)).to.eq(DRIP + BUY_IN)
      expect(await balanceOf(w, loser)).to.eq(DRIP - BUY_IN)
    })

    it("an underpayment is refunded by the token and the table is cancelled with full refunds", async function () {
      const id = await createTable(w, s[0], cfg({ buyIn: BUY_IN, maxPlayers: 3 }))
      await joinStaked(w, id, s[1])
      await joinStaked(w, id, s[2], BUY_IN - 1n)
      expect(await balanceOf(w, s[2])).to.eq(DRIP) // refunded inside the same transfer
      await joinStaked(w, id, s[3])

      const { allPaid, receipt } = await finalizePayment(w, id)
      expect(allPaid).to.eq(false)
      recordHCU("finalizePayment.false.refund3", receipt!)
      expect((await w.game.getTable(id)).phase).to.eq(Phase.Cancelled)
      for (const p of [s[1], s[2], s[3]]) expect(await balanceOf(w, p)).to.eq(DRIP)
    })

    it("an overpayment is refused the same way", async function () {
      const id = await createTable(w, s[0], cfg({ buyIn: BUY_IN }))
      await joinStaked(w, id, s[1], BUY_IN + 1n)
      expect(await balanceOf(w, s[1])).to.eq(DRIP)
      await joinStaked(w, id, s[2])
      expect((await finalizePayment(w, id)).allPaid).to.eq(false)
      expect(await balanceOf(w, s[2])).to.eq(DRIP)
    })

    it("a player with no balance moves an encrypted 0 and is caught by the aggregate check", async function () {
      const broke = s[5]
      const id = await createTable(w, s[0], cfg({ buyIn: BUY_IN }))
      await joinStaked(w, id, s[1])
      await joinStaked(w, id, broke) // does not revert: the token silently transfers 0
      expect((await finalizePayment(w, id)).allPaid).to.eq(false)
      expect(await balanceOf(w, s[1])).to.eq(DRIP)
    })

    it("bots can join through an operator approval without encrypting anything", async function () {
      const bot = s[3]
      const id = await createTable(w, s[0], cfg({ buyIn: BUY_IN }))
      await joinStaked(w, id, s[1])
      recordHCU("join.operator.fills+paymentCheck", (await joinAsOperator(w, id, bot))!)
      expect(await balanceOf(w, bot)).to.eq(DRIP - BUY_IN)
      expect((await finalizePayment(w, id)).allPaid).to.eq(true)
    })

    it("an operator join with a short balance is caught too", async function () {
      const broke = s[6]
      const id = await createTable(w, s[0], cfg({ buyIn: BUY_IN }))
      await joinStaked(w, id, s[1])
      await joinAsOperator(w, id, broke)
      expect((await finalizePayment(w, id)).allPaid).to.eq(false)
    })

    it("leaving before the start refunds the seat", async function () {
      const id = await createTable(w, s[0], cfg({ buyIn: BUY_IN, maxPlayers: 3 }))
      await joinStaked(w, id, s[1])
      await w.game.connect(s[1]).leave(id)
      expect(await balanceOf(w, s[1])).to.eq(DRIP)
    })

    it("a payment check cannot be finalized twice", async function () {
      const id = await createTable(w, s[0], cfg({ buyIn: BUY_IN }))
      await joinStaked(w, id, s[1])
      await joinStaked(w, id, s[2])
      const t = await w.game.getTable(id)
      const res = await fhevm.publicDecrypt([t.pending])
      await w.game.finalizePayment(id, true, res.decryptionProof)
      await expect(w.game.finalizePayment(id, true, res.decryptionProof)).to.be.revertedWithCustomError(
        w.game,
        "WrongPhase",
      )
    })
  })

  describe("abandon", function () {
    it("a reveal that never arrives can be abandoned after the timeout, refunding everyone", async function () {
      const id = await createTable(w, s[0], cfg({ buyIn: BUY_IN, maxPlayers: 3, dicePerPlayer: 2 }))
      for (const p of [s[1], s[2], s[3]]) await joinStaked(w, id, p)
      await finalizePayment(w, id)
      await w.game.connect(s[1]).bid(id, 1, 2)
      await w.game.connect(s[2]).challenge(id)

      await expect(w.game.abandon(id)).to.be.revertedWithCustomError(w.game, "DeadlineNotReached")
      await time.increase(3601)
      await w.game.connect(s[9]).abandon(id)
      expect((await w.game.getTable(id)).phase).to.eq(Phase.Cancelled)
      for (const p of [s[1], s[2], s[3]]) expect(await balanceOf(w, p)).to.eq(DRIP)
    })

    it("abandon is only for pending decryptions", async function () {
      const id = await createTable(w, s[0], cfg())
      await expect(w.game.abandon(id)).to.be.revertedWithCustomError(w.game, "WrongPhase")
    })
  })

  describe("access", function () {
    it("only the token can call the transfer hook", async function () {
      const id = await createTable(w, s[0], cfg({ buyIn: BUY_IN }))
      const data = ethers.AbiCoder.defaultAbiCoder().encode(["uint256"], [id])
      await expect(
        w.game.connect(s[1]).onConfidentialTransferReceived(s[1].address, s[1].address, ethers.ZeroHash, data),
      ).to.be.revertedWithCustomError(w.game, "OnlyToken")
    })

    it("a staked transfer to a free table reverts and moves nothing", async function () {
      const id = await createTable(w, s[0], cfg())
      await expect(joinStaked(w, id, s[1])).to.be.reverted
      expect(await balanceOf(w, s[1])).to.eq(DRIP)
    })

    it("the pot is readable by the game only", async function () {
      const id = await createTable(w, s[0], cfg({ buyIn: BUY_IN, maxPlayers: 3 }))
      await joinStaked(w, id, s[1])
      const pot = await w.game.potHandle(id)
      const acl = new ethers.Contract(
        (await fhevm.getCoprocessorConfig(w.gameAddr)).ACLAddress,
        ["function isAllowed(bytes32,address) view returns (bool)"],
        ethers.provider,
      )
      expect(await acl.isAllowed(pot, w.gameAddr)).to.eq(true)
      expect(await acl.isAllowed(pot, s[1].address)).to.eq(false)
    })
  })
})
