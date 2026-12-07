import { encodeAbiParameters, parseEventLogs, type Address, type Hex } from "viem"
import type { EncryptParams, EncryptResult } from "@zama-fhe/sdk"
import { diceTableAbi } from "../config/abi.ts"
import { confidentialTokenAbi } from "../config/token-abi.ts"
import { Phase } from "../config/network.ts"
import { GAME, TOKEN } from "./game.ts"
import type { useTx } from "./useTx.ts"

type Tx = ReturnType<typeof useTx>
type Encrypt = (p: EncryptParams) => Promise<EncryptResult>
type PublicDecrypt = (handles: Hex[]) => Promise<{ clearValues: Record<string, unknown>; decryptionProof: Hex }>

export type TableConfig = {
  buyIn: bigint
  maxPlayers: number
  dicePerPlayer: number
  turnTimeout: number
  onesWild: boolean
  revealCount: boolean
}

export async function createTable(tx: Tx, cfg: TableConfig): Promise<bigint> {
  const r = await tx.run("Create table", { address: GAME, abi: diceTableAbi, functionName: "createTable", args: [cfg] })
  const [ev] = parseEventLogs({ abi: diceTableAbi, logs: r.logs, eventName: "TableCreated" })
  return ev.args.tableId
}

/**
 * Free tables: one plain transaction. Staked tables: the buy-in is encrypted in the browser and sent with
 * confidentialTransferAndCall, so the amount never appears in plaintext onchain.
 */
export async function joinTable(tx: Tx, encrypt: Encrypt, id: bigint, buyIn: bigint, me: Address, onEncrypting?: (v: boolean) => void) {
  if (buyIn === 0n) {
    return tx.run("Join table", { address: GAME, abi: diceTableAbi, functionName: "joinFree", args: [id] })
  }
  onEncrypting?.(true)
  let enc: EncryptResult
  try {
    enc = await encrypt({ values: [{ value: buyIn, type: "euint64" }], contractAddress: TOKEN, userAddress: me })
  } finally {
    onEncrypting?.(false)
  }
  return tx.run("Join with an encrypted buy-in", {
    address: TOKEN,
    abi: confidentialTokenAbi,
    functionName: "confidentialTransferAndCall",
    args: [GAME, enc.encryptedValues[0], enc.inputProof, encodeAbiParameters([{ type: "uint256" }], [id])],
  })
}

/** Posts a pending public decryption with its KMS proof. The keeper usually does this, but anyone can. */
export async function finalizePending(tx: Tx, decrypt: PublicDecrypt, id: bigint, phase: number, pending: Hex) {
  const r = await decrypt([pending])
  const v = r.clearValues[pending]
  if (phase === Phase.PaymentCheck) {
    return tx.run("Post payment check", { address: GAME, abi: diceTableAbi, functionName: "finalizePayment", args: [id, Boolean(v), r.decryptionProof] })
  }
  const revealed = typeof v === "boolean" ? (v ? 1 : 0) : Number(v)
  return tx.run("Post verdict", { address: GAME, abi: diceTableAbi, functionName: "resolve", args: [id, revealed, r.decryptionProof] })
}
