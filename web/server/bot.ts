// House bots and keeper. Runs server-side (Vercel functions or the local keeper).
//
// A bot is an ordinary player: its own key, its own seat, its own ACL grants. It decrypts only its own dice through
// the same user-decryption path as a human, so it can never see anyone else's hand. The keeper part only fetches
// public decryptions and posts the KMS proof, which any player could also do from the UI.
import { createPublicClient, createWalletClient, http, type Address, type Hex, type PublicClient } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { ZamaSDK, cleartext, memoryStorage } from "@zama-fhe/sdk"
import { createConfig } from "@zama-fhe/sdk/viem"
import { node } from "@zama-fhe/sdk/node"
import { diceTableAbi, chipFaucetAbi } from "../src/config/abi.ts"
import { confidentialTokenAbi } from "../src/config/token-abi.ts"
import { networkFor, Phase, ZERO_HANDLE, type Network } from "../src/config/network.ts"
import { decide } from "../src/game/strategy.ts"

export type ServerEnv = { chainId: number; rpcUrl?: string; botKeys: Hex[] }

type Bot = {
  address: Address
  sdk: ZamaSDK
  write: (fn: string, args: readonly unknown[], to?: Address) => Promise<Hex>
}

let cached: { key: string; net: Network; pub: PublicClient; bots: Bot[] } | undefined

function setup(env: ServerEnv) {
  const key = `${env.chainId}|${env.rpcUrl}|${env.botKeys.join(",")}`
  if (cached?.key === key) return cached
  const net = networkFor(env.chainId, env.rpcUrl)
  if (!net.deployment) throw new Error(`no deployment for chain ${env.chainId}`)
  const pub = createPublicClient({ chain: net.viemChain, transport: http(net.rpcUrl) }) as PublicClient
  const game = net.deployment.game
  const bots = env.botKeys.map((pk) => {
    const account = privateKeyToAccount(pk)
    const wallet = createWalletClient({ account, chain: net.viemChain, transport: http(net.rpcUrl) })
    const sdk = new ZamaSDK(
      createConfig({
        chains: [net.fheChain],
        publicClient: pub,
        walletClient: wallet,
        relayers: { [net.fheChain.id]: net.isLocal ? cleartext() : node() },
        storage: memoryStorage,
      }),
    )
    const write = async (fn: string, args: readonly unknown[], to: Address = game) => {
      const abi = to === game ? diceTableAbi : to === net.deployment!.faucet ? chipFaucetAbi : confidentialTokenAbi
      // Simulate first so a lost race (someone else already acted) costs nothing.
      const { request } = await pub.simulateContract({ account, address: to, abi, functionName: fn, args } as never)
      const hash = await wallet.writeContract(request as never)
      const r = await pub.waitForTransactionReceipt({ hash })
      if (r.status !== "success") throw new Error(`${fn} reverted`)
      return hash
    }
    return { address: account.address, sdk, write }
  })
  cached = { key, net, pub, bots }
  return cached
}

async function readTable(env: ServerEnv, tableId: bigint) {
  const { net, pub } = setup(env)
  return pub.readContract({ address: net.deployment!.game, abi: diceTableAbi, functionName: "getTable", args: [tableId] })
}

/** Seats up to `count` house bots at an open table. Staked tables use the operator path, so bots never encrypt. */
export async function seatBots(env: ServerEnv, tableId: bigint, count: number) {
  const { net, pub, bots } = setup(env)
  const d = net.deployment!
  const seated: Address[] = []
  for (const bot of bots) {
    const t = await readTable(env, tableId)
    if (Number(t.phase) !== Phase.Open || seated.length >= count) break
    if (t.players.includes(bot.address)) continue
    if (t.cfg.buyIn === 0n) {
      await bot.write("joinFree", [tableId])
    } else {
      // Top up from the faucet (ignored while cooling down) and make sure the game may pull the buy-in.
      await bot.write("drip", [], d.faucet).catch(() => undefined)
      const isOp = await pub.readContract({ address: d.token, abi: confidentialTokenAbi, functionName: "isOperator", args: [bot.address, d.game] })
      if (!isOp) await bot.write("setOperator", [d.game, Math.floor(Date.now() / 1000) + 30 * 86400], d.token)
      await bot.write("joinWithOperator", [tableId])
    }
    seated.push(bot.address)
  }
  return seated
}

/**
 * Moves a table forward by one step if a bot or the keeper can: posts a pending public decryption with its proof, or
 * plays the turn of a seated bot. Safe to call repeatedly and concurrently, it re-reads state and simulates first.
 */
export async function tick(env: ServerEnv, tableId: bigint): Promise<string> {
  const { bots } = setup(env)
  const t = await readTable(env, tableId)
  const phase = Number(t.phase)

  if ((phase === Phase.PaymentCheck || phase === Phase.Revealing) && t.pending !== ZERO_HANDLE) {
    const keeper = bots[0]
    const r = await keeper.sdk.decryption.decryptPublicValues([t.pending])
    const v = r.clearValues[t.pending]
    if (phase === Phase.PaymentCheck) {
      await keeper.write("finalizePayment", [tableId, Boolean(v), r.decryptionProof])
      return `payment checked: ${Boolean(v)}`
    }
    const revealed = typeof v === "boolean" ? (v ? 1 : 0) : Number(v)
    await keeper.write("resolve", [tableId, revealed, r.decryptionProof])
    return `challenge resolved: ${revealed}`
  }

  if (phase !== Phase.Bidding) return "nothing to do"
  const bot = bots.find((b) => b.address === t.players[Number(t.turn)])
  if (!bot) return "waiting for a human"

  const handles = (await setup(env).pub.readContract({
    address: setup(env).net.deployment!.game,
    abi: diceTableAbi,
    functionName: "diceOf",
    args: [tableId, bot.address],
  })) as readonly Hex[]
  const clear = await bot.sdk.decryption.decryptValues(
    handles.map((h) => ({ encryptedValue: h, contractAddress: setup(env).net.deployment!.game })),
  )
  const myDice = handles.map((h) => Number(clear[h]) + 1)
  const diceInPlay = t.dice.reduce((a, b) => a + Number(b), 0)
  const decision = decide({
    myDice,
    diceInPlay,
    onesWild: t.cfg.onesWild,
    current: t.bidQuantity > 0 ? { quantity: t.bidQuantity, face: t.bidFace } : null,
    level: "normal",
    rand: Math.random,
  })
  if (decision.kind === "challenge") {
    await bot.write("challenge", [tableId])
    return "bot challenged"
  }
  await bot.write("bid", [tableId, decision.bid.quantity, decision.bid.face])
  return `bot bid ${decision.bid.quantity} x ${decision.bid.face}`
}

export function envFromProcess(): ServerEnv {
  const chainId = Number(process.env.CHAIN_ID ?? 11155111)
  const botKeys = (process.env.BOT_KEYS ?? "").split(",").map((k) => k.trim()).filter(Boolean) as Hex[]
  if (botKeys.length === 0) throw new Error("BOT_KEYS is not set")
  return { chainId, rpcUrl: process.env.RPC_URL || undefined, botKeys }
}
