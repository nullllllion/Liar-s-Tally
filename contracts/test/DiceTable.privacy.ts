import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm } from "hardhat";
import { expect } from "chai";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { World, allTrueDice, cfg, createTable, deployAll, matching, pendingDecryption, seatFree } from "./helpers";

// Same reads the frontend's Privacy X-ray makes against the ACL contract.
const ACL_ABI = [
  "function isAllowed(bytes32 handle, address account) view returns (bool)",
  "function isAllowedForDecryption(bytes32 handle) view returns (bool)",
  "event AllowedForDecryption(address indexed caller, bytes32[] handlesList)",
]

describe("DiceTable: privacy and proofs", function () {
  let s: HardhatEthersSigner[]
  let w: World
  let acl: InstanceType<typeof ethers.Contract>

  before(async function () {
    if (!fhevm.isMock) this.skip()
    s = await ethers.getSigners()
    const { ACLAddress } = await fhevm.getCoprocessorConfig(await (await deployAll()).game.getAddress())
    acl = new ethers.Contract(ACLAddress, ACL_ABI, ethers.provider)
  })

  beforeEach(async function () {
    w = await deployAll()
  })

  async function cannotUserDecrypt(handle: string, who: HardhatEthersSigner) {
    try {
      await fhevm.userDecryptEuint(FhevmType.euint8, handle, w.gameAddr, who)
      return false
    } catch {
      return true
    }
  }

  async function cannotPublicDecrypt(handle: string) {
    try {
      await fhevm.publicDecrypt([handle])
      return false
    } catch {
      return true
    }
  }

  it("ACL matrix: each die is readable by its owner and the game only, never public", async function () {
    const id = await createTable(w, s[0], cfg({ maxPlayers: 3, dicePerPlayer: 2 }))
    const players = [s[1], s[2], s[3]]
    await seatFree(w, id, players)
    const outsider = s[7]

    for (const owner of players) {
      for (const h of await w.game.diceOf(id, owner.address)) {
        expect(await acl.isAllowed(h, owner.address)).to.eq(true)
        expect(await acl.isAllowed(h, w.gameAddr)).to.eq(true)
        for (const other of [...players.filter((p) => p !== owner), outsider]) {
          expect(await acl.isAllowed(h, other.address)).to.eq(false)
          expect(await cannotUserDecrypt(h, other)).to.eq(true)
        }
        expect(await acl.isAllowedForDecryption(h)).to.eq(false)
        expect(await cannotPublicDecrypt(h)).to.eq(true)
        const v = await fhevm.userDecryptEuint(FhevmType.euint8, h, w.gameAddr, owner)
        expect(Number(v)).to.be.within(0, 5)
      }
    }
  })

  it("a challenge makes exactly one handle public (the verdict), and still no die", async function () {
    const id = await createTable(w, s[0], cfg({ maxPlayers: 3 }))
    await seatFree(w, id, [s[1], s[2], s[3]])
    await w.game.connect(s[1]).bid(id, 2, 5)
    const receipt = await (await w.game.connect(s[2]).challenge(id)).wait()

    const published = receipt!.logs
      .filter((l) => l.address.toLowerCase() === (acl.target as string).toLowerCase())
      .map((l) => acl.interface.parseLog(l))
      .filter((e) => e?.name === "AllowedForDecryption")
      .flatMap((e) => e!.args.handlesList as string[])
    const t = await w.game.getTable(id)
    expect(published).to.deep.eq([t.pending])

    for (const p of [s[1], s[2], s[3]]) {
      for (const h of await w.game.diceOf(id, p.address)) expect(await acl.isAllowedForDecryption(h)).to.eq(false)
    }
  })

  it("the verdict is a boolean, not the count", async function () {
    const id = await createTable(w, s[0], cfg({ maxPlayers: 2, dicePerPlayer: 5 }))
    await seatFree(w, id, [s[1], s[2]])
    const dice = await allTrueDice(w, id)
    await w.game.connect(s[1]).bid(id, 1, 3)
    await w.game.connect(s[2]).challenge(id)
    const t = await w.game.getTable(id)
    const res = await fhevm.publicDecrypt([t.pending])
    expect(typeof res.clearValues[t.pending]).to.eq("boolean")
    expect(res.clearValues[t.pending]).to.eq(matching(dice, 3, true) >= 1)
  })

  it("the op trace of a challenge does not depend on the hidden dice", async function () {
    // Two identical tables, with bids chosen so one verdict is true and the other false.
    const traces: string[][] = []
    const verdicts: boolean[] = []
    for (const quantity of [1, 4]) {
      const id = await createTable(w, s[0], cfg({ maxPlayers: 2, dicePerPlayer: 2 }))
      await seatFree(w, id, [s[1], s[2]])
      await w.game.connect(s[1]).bid(id, quantity, 6)
      const r = await (await w.game.connect(s[2]).challenge(id)).wait()
      traces.push(fhevm.parseCoprocessorEvents(r!.logs).map((e) => e.eventName))
      verdicts.push((await pendingDecryption(w, id)).revealed === 1)
    }
    expect(traces[0].length).to.be.greaterThan(0)
    expect(traces[0]).to.deep.eq(traces[1])
    expect(verdicts[1]).to.eq(false) // 4 sixes out of 4 dice with wild ones is almost never true
  })

  describe("proof handling", function () {
    async function challengedTable() {
      const id = await createTable(w, s[0], cfg())
      await seatFree(w, id, [s[1], s[2]])
      await w.game.connect(s[1]).bid(id, 1, 4)
      await w.game.connect(s[2]).challenge(id)
      return id
    }

    it("a resolve cannot be replayed", async function () {
      const id = await challengedTable()
      const d = await pendingDecryption(w, id)
      await w.game.resolve(id, d.revealed, d.proof)
      await expect(w.game.resolve(id, d.revealed, d.proof)).to.be.revertedWithCustomError(w.game, "WrongPhase")
    })

    it("a wrong cleartext is rejected", async function () {
      const id = await challengedTable()
      const d = await pendingDecryption(w, id)
      await expect(w.game.resolve(id, 1 - d.revealed, d.proof)).to.be.reverted
      await expect(w.game.resolve(id, 2, d.proof)).to.be.reverted
    })

    it("a proof for another table's handle is rejected", async function () {
      const a = await challengedTable()
      const b = await challengedTable()
      const da = await pendingDecryption(w, a)
      const db = await pendingDecryption(w, b)
      if (da.revealed === db.revealed) {
        await expect(w.game.resolve(b, da.revealed, da.proof)).to.be.reverted
      } else {
        await expect(w.game.resolve(b, db.revealed, da.proof)).to.be.reverted
      }
    })

    it("anyone can resolve with a valid proof", async function () {
      const id = await challengedTable()
      const d = await pendingDecryption(w, id)
      await expect(w.game.connect(s[9]).resolve(id, d.revealed, d.proof)).to.emit(w.game, "ChallengeResolved")
    })
  })
})
