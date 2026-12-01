import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import * as fs from "fs";
import { ChipFaucet, DiceTable, MockConfidentialUSDT, MockUSDT } from "../types";

export const BUY_IN = 10_000_000n // 10 cUSDT (6 decimals)
export const DRIP = 100_000_000n // 100 cUSDT per faucet drip

export type Cfg = {
  buyIn: bigint
  maxPlayers: number
  dicePerPlayer: number
  turnTimeout: number
  onesWild: boolean
  revealCount: boolean
}

export const cfg = (over: Partial<Cfg> = {}): Cfg => ({
  buyIn: 0n,
  maxPlayers: 2,
  dicePerPlayer: 2,
  turnTimeout: 120,
  onesWild: true,
  revealCount: false,
  ...over,
})

export const Phase = { None: 0, Open: 1, PaymentCheck: 2, Bidding: 3, Revealing: 4, Finished: 5, Cancelled: 6 }

export async function deployAll() {
  const usdt = (await (await ethers.getContractFactory("MockUSDT")).deploy()) as MockUSDT
  const token = (await (await ethers.getContractFactory("MockConfidentialUSDT")).deploy(await usdt.getAddress())) as MockConfidentialUSDT
  const faucet = (await (await ethers.getContractFactory("ChipFaucet")).deploy(await usdt.getAddress(), await token.getAddress(), DRIP)) as ChipFaucet
  const game = (await (await ethers.getContractFactory("DiceTable")).deploy(await token.getAddress())) as DiceTable
  return { usdt, token, faucet, game, gameAddr: await game.getAddress(), tokenAddr: await token.getAddress() }
}

export type World = Awaited<ReturnType<typeof deployAll>>

export async function createTable(w: World, creator: HardhatEthersSigner, c: Cfg) {
  const tx = await w.game.connect(creator).createTable(c)
  await tx.wait()
  return await w.game.tableCount()
}

/** Seats players at a free table in order. A full table starts by itself. */
export async function seatFree(w: World, id: bigint, players: HardhatEthersSigner[]) {
  for (const p of players) await (await w.game.connect(p).joinFree(id)).wait()
}

export async function joinStaked(w: World, id: bigint, p: HardhatEthersSigner, amount = BUY_IN) {
  const enc = await fhevm.createEncryptedInput(w.tokenAddr, p.address).add64(amount).encrypt()
  const data = ethers.AbiCoder.defaultAbiCoder().encode(["uint256"], [id])
  const tx = await w.token
    .connect(p)
    ["confidentialTransferAndCall(address,bytes32,bytes,bytes)"](w.gameAddr, enc.handles[0], enc.inputProof, data)
  return tx.wait()
}

export async function joinAsOperator(w: World, id: bigint, p: HardhatEthersSigner) {
  const until = Math.floor(Date.now() / 1000) + 3600 * 24 * 365
  await (await w.token.connect(p).setOperator(w.gameAddr, until)).wait()
  return (await w.game.connect(p).joinWithOperator(id)).wait()
}

export async function balanceOf(w: World, p: HardhatEthersSigner) {
  const h = await w.token.confidentialBalanceOf(p.address)
  if (h === ethers.ZeroHash) return 0n
  return fhevm.userDecryptEuint(FhevmType.euint64, h, w.tokenAddr, p)
}

/** Ground truth for tests only: reads dice without ACL through the mock debugger. Faces 1..6. */
export async function trueDice(w: World, id: bigint, player: string) {
  const hs = await w.game.diceOf(id, player)
  const out: number[] = []
  for (const h of hs) out.push(Number(await fhevm.debugger.decryptEuint(FhevmType.euint8, h)) + 1)
  return out
}

/** Decrypts as the player would, through the ACL-checked user decryption path. */
export async function myDice(w: World, id: bigint, p: HardhatEthersSigner) {
  const hs = await w.game.diceOf(id, p.address)
  const out: number[] = []
  for (const h of hs) out.push(Number(await fhevm.userDecryptEuint(FhevmType.euint8, h, w.gameAddr, p)) + 1)
  return out
}

export async function allTrueDice(w: World, id: bigint) {
  const t = await w.game.getTable(id)
  const all: number[] = []
  for (let i = 0; i < t.players.length; i++) if (t.dice[i] > 0n) all.push(...(await trueDice(w, id, t.players[i])))
  return all
}

export const matching = (dice: number[], face: number, onesWild: boolean) =>
  dice.filter((d) => d === face || (onesWild && d === 1)).length

/** Fetches the pending public decryption with its KMS proof, as a keeper or player would. */
export async function pendingDecryption(w: World, id: bigint) {
  const t = await w.game.getTable(id)
  const res = await fhevm.publicDecrypt([t.pending])
  const v = res.clearValues[t.pending]
  const revealed = typeof v === "boolean" ? (v ? 1 : 0) : Number(v)
  return { handle: t.pending, revealed, proof: res.decryptionProof }
}

export async function resolvePending(w: World, id: bigint, caller?: HardhatEthersSigner) {
  const d = await pendingDecryption(w, id)
  const g = caller ? w.game.connect(caller) : w.game
  return (await g.resolve(id, d.revealed, d.proof)).wait()
}

export async function finalizePayment(w: World, id: bigint) {
  const d = await pendingDecryption(w, id)
  return { allPaid: d.revealed === 1, receipt: await (await w.game.finalizePayment(id, d.revealed === 1, d.proof)).wait() }
}

export async function signerAt(id: bigint, w: World, seat: number | bigint, signers: HardhatEthersSigner[]) {
  const t = await w.game.getTable(id)
  const addr = t.players[Number(seat)]
  return signers.find((s) => s.address === addr)!
}

// HCU report shared by all test files, written once at the end of the run.
const hcu: Record<string, { globalHCU: number; maxHCUDepth: number; gasUsed: string }> = {}
export function recordHCU(label: string, receipt: { gasUsed: bigint } & object) {
  const info = fhevm.computeTransactionHCU(receipt as never)
  hcu[label] = { globalHCU: info.globalHCU, maxHCUDepth: info.maxHCUDepth, gasUsed: receipt.gasUsed.toString() }
  return info
}
process.on("exit", () => {
  if (Object.keys(hcu).length === 0) return
  fs.mkdirSync("reports", { recursive: true })
  fs.writeFileSync("reports/hcu.json", JSON.stringify(hcu, null, 2))
})
