// End-to-end: a "human" plays a full staked game against a house bot through the same APIs the browser uses.
//   local:   node scripts/e2e-vs-bot.ts                       (needs the local node, deploy and local keeper)
//   sepolia: CHAIN_ID=11155111 HUMAN_KEY=0x.. API=https://<app>/api node scripts/e2e-vs-bot.ts
// Writes a verification report (every round's handles, verdicts and proof checks) to e2e-report-<chain>.json.
import { createPublicClient, createWalletClient, http, encodeAbiParameters, type Hex } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { ZamaSDK, cleartext, memoryStorage } from "@zama-fhe/sdk"
import { createConfig } from "@zama-fhe/sdk/viem"
import { node } from "@zama-fhe/sdk/node"
import { writeFileSync } from "node:fs"
import { diceTableAbi, chipFaucetAbi } from "../src/config/abi.ts"
import { confidentialTokenAbi, kmsVerifierAbi } from "../src/config/token-abi.ts"
import { networkFor, Phase } from "../src/config/network.ts"
import { decide } from "../src/game/strategy.ts"

const chainId = Number(process.env.CHAIN_ID ?? 31337)
const API = process.env.API ?? "http://127.0.0.1:8787/api"
const HUMAN_KEY = (process.env.HUMAN_KEY ?? "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d") as Hex // hardhat #1
const net = networkFor(chainId, process.env.RPC_URL)
const d = net.deployment!
const account = privateKeyToAccount(HUMAN_KEY)
const pub = createPublicClient({ chain: net.viemChain, transport: http(net.rpcUrl) })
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
const report: Record<string, unknown> = { chainId, game: d.game, human: account.address, started: new Date().toISOString(), rounds: [] }
const t0 = performance.now()
const log = (m: string) => console.log(`[${((performance.now() - t0) / 1000).toFixed(1)}s] ${m}`)

async function send(address: Hex, abi: readonly unknown[], functionName: string, args: readonly unknown[] = []) {
  const { request } = await pub.simulateContract({ account, address, abi, functionName, args } as never)
  const hash = await wallet.writeContract(request as never)
  const r = await pub.waitForTransactionReceipt({ hash })
  if (r.status !== "success") throw new Error(`${functionName} reverted`)
  return r
}
const post = (path: string, body: unknown) =>
  fetch(`${API}/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json())
const table = (id: bigint) => pub.readContract({ address: d.game, abi: diceTableAbi, functionName: "getTable", args: [id] })

async function balance() {
  const h = (await pub.readContract({ address: d.token, abi: confidentialTokenAbi, functionName: "confidentialBalanceOf", args: [account.address] })) as Hex
  const v = await sdk.decryption.decryptValues([{ encryptedValue: h, contractAddress: d.token }])
  return BigInt(v[h] as bigint)
}

async function main() {
  const BUY_IN = 10_000_000n
  await send(d.faucet, chipFaucetAbi, "drip").catch(() => log("faucet cooling down, using existing balance"))
  const before = await balance()
  log(`balance ${before}`)

  const created = await send(d.game, diceTableAbi, "createTable", [
    { buyIn: BUY_IN, maxPlayers: 2, dicePerPlayer: 2, turnTimeout: 300, onesWild: true, revealCount: false },
  ])
  const id = (await pub.readContract({ address: d.game, abi: diceTableAbi, functionName: "tableCount" })) as bigint
  report.tableId = id.toString()
  report.createTx = created.transactionHash
  log(`created table ${id}`)

  const enc = await sdk.encrypt({ values: [{ value: BUY_IN, type: "euint64" }], contractAddress: d.token, userAddress: account.address })
  await send(d.token, confidentialTokenAbi, "confidentialTransferAndCall", [
    d.game,
    enc.encryptedValues[0],
    enc.inputProof,
    encodeAbiParameters([{ type: "uint256" }], [id]),
  ])
  log("joined with an encrypted buy-in")
  log(`seat bots: ${JSON.stringify(await post("seat-bots", { tableId: id.toString(), count: 1 }))}`)

  const kms = net.fheChain.kmsContractAddress
  for (let step = 0; step < 300; step++) {
    const t = await table(id)
    const phase = Number(t.phase)
    if (phase === Phase.Finished || phase === Phase.Cancelled) break
    if (phase === Phase.PaymentCheck || phase === Phase.Revealing) {
      // Resolve it ourselves, exactly as the UI does, and check the proof onchain before submitting.
      const r = await sdk.decryption.decryptPublicValues([t.pending])
      const ok = await pub.simulateContract({
        address: kms,
        abi: kmsVerifierAbi,
        functionName: "verifyDecryptionEIP712KMSSignatures",
        args: [[t.pending], r.abiEncodedClearValues, r.decryptionProof],
      }).then((x) => x.result).catch(() => "unverifiable on this chain")
      const v = r.clearValues[t.pending]
      if (phase === Phase.PaymentCheck) {
        log(`payment check: ${v} (proof valid: ${ok})`)
        await send(d.game, diceTableAbi, "finalizePayment", [id, Boolean(v), r.decryptionProof]).catch((e) => log(`finalize raced: ${e.shortMessage ?? e}`))
      } else {
        const revealed = typeof v === "boolean" ? (v ? 1 : 0) : Number(v)
        ;(report.rounds as unknown[]).push({ round: t.round, bid: `${t.bidQuantity} x ${t.bidFace}`, resultHandle: t.pending, verdict: revealed, proofValid: ok })
        log(`challenge: bid ${t.bidQuantity} x ${t.bidFace} -> verdict ${revealed} (proof valid: ${ok})`)
        await send(d.game, diceTableAbi, "resolve", [id, revealed, r.decryptionProof]).catch((e) => log(`resolve raced: ${e.shortMessage ?? e}`))
      }
      continue
    }
    if (phase === Phase.Bidding && t.players[Number(t.turn)] === account.address) {
      const hs = (await pub.readContract({ address: d.game, abi: diceTableAbi, functionName: "diceOf", args: [id, account.address] })) as readonly Hex[]
      const clear = await sdk.decryption.decryptValues(hs.map((h) => ({ encryptedValue: h, contractAddress: d.game })))
      const myDice = hs.map((h) => Number(clear[h]) + 1)
      const dec = decide({
        myDice,
        diceInPlay: t.dice.reduce((a, b) => a + Number(b), 0),
        onesWild: true,
        current: t.bidQuantity > 0 ? { quantity: t.bidQuantity, face: t.bidFace } : null,
        level: "easy",
        rand: Math.random,
      })
      log(`my dice ${myDice.join(",")} -> ${dec.kind === "bid" ? `bid ${dec.bid.quantity} x ${dec.bid.face}` : "challenge"}`)
      if (dec.kind === "bid") await send(d.game, diceTableAbi, "bid", [id, dec.bid.quantity, dec.bid.face])
      else await send(d.game, diceTableAbi, "challenge", [id])
      continue
    }
    const r = await post("tick", { tableId: id.toString() })
    if (r.result && r.result !== "waiting for a human") log(`keeper: ${r.result}`)
    await new Promise((res) => setTimeout(res, net.isLocal ? 300 : 3000))
  }

  const t = await table(id)
  const after = await balance()
  report.phase = Number(t.phase)
  report.winner = t.winner
  report.balanceDelta = (after - before).toString()
  report.seconds = Math.round((performance.now() - t0) / 1000)
  const iWon = t.winner === account.address
  log(`finished: winner ${t.winner} (${iWon ? "human" : "bot"}), balance change ${after - before}`)
  if (Number(t.phase) !== Phase.Finished) throw new Error("game did not finish")
  if (after - before !== (iWon ? BUY_IN : -BUY_IN)) throw new Error("unexpected payout")
  writeFileSync(`e2e-report-${chainId}.json`, JSON.stringify(report, null, 2))
}

main().then(() => process.exit(0)).catch((e) => {
  console.error("E2E FAILED", e)
  process.exit(1)
})
