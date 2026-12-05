// Local development keeper: serves /api/tick and /api/seat-bots on :8787 (Vite proxies /api here) and, every two
// seconds, ticks every table that has a seated bot or a pending decryption. Uses public hardhat keys only.
import { createServer } from "node:http"
import { createPublicClient, http } from "viem"
import { handleSeatBots, handleTick } from "../server/http.ts"
import { tick, envFromProcess } from "../server/bot.ts"
import { diceTableAbi } from "../src/config/abi.ts"
import { networkFor, Phase } from "../src/config/network.ts"

// Hardhat default accounts 7, 8 and 9 (publicly known keys, local chain only).
process.env.CHAIN_ID ??= "31337"
process.env.BOT_KEYS ??= [
  "0x4bbbf85ce3377467afe5d46f804f221813b2bb87f24d81f60f1fcdbf7cbf4356",
  "0xdbda1821b80551c9d65939329250298aa3472ba22feea921c0cf5d620ea67b97",
  "0x2a871d0798f97d79848a013d4936a73bf4cc922c825d33c1cf7073dff6d409c6",
].join(",")

const toRequest = async (req: import("node:http").IncomingMessage) => {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  return new Request("http://local" + req.url, { method: req.method, body: Buffer.concat(chunks), headers: { "content-type": "application/json" } })
}

createServer(async (req, res) => {
  const handler = req.url?.startsWith("/api/tick") ? handleTick : req.url?.startsWith("/api/seat-bots") ? handleSeatBots : undefined
  if (!handler || req.method !== "POST") {
    res.writeHead(404).end()
    return
  }
  const out = await handler(await toRequest(req))
  res.writeHead(out.status, { "content-type": "application/json" }).end(await out.text())
}).listen(8787, () => console.log("local keeper on http://127.0.0.1:8787"))

const env = envFromProcess()
const net = networkFor(env.chainId)
const pub = createPublicClient({ chain: net.viemChain, transport: http(net.rpcUrl) })
const botSet = new Set<string>()
const busy = new Set<bigint>()

async function loop() {
  try {
    const n = (await pub.readContract({ address: net.deployment!.game, abi: diceTableAbi, functionName: "tableCount" })) as bigint
    for (let id = n; id > 0n && id > n - 30n; id--) {
      if (busy.has(id)) continue
      const t = await pub.readContract({ address: net.deployment!.game, abi: diceTableAbi, functionName: "getTable", args: [id] })
      const phase = Number(t.phase)
      const hasBot = t.players.some((p) => botSet.has(p.toLowerCase()))
      if (phase === Phase.PaymentCheck || phase === Phase.Revealing || (phase === Phase.Bidding && hasBot)) {
        busy.add(id)
        tick(env, id)
          .then((r) => r !== "waiting for a human" && console.log(`table ${id}: ${r}`))
          .catch((e) => console.log(`table ${id}: ${String(e?.shortMessage ?? e?.message ?? e).slice(0, 120)}`))
          .finally(() => busy.delete(id))
      }
    }
  } catch (e) {
    console.log("keeper loop:", String((e as Error)?.message ?? e).slice(0, 160))
  }
  setTimeout(loop, 2000)
}

const { privateKeyToAccount } = await import("viem/accounts")
for (const k of env.botKeys) botSet.add(privateKeyToAccount(k).address.toLowerCase())
loop()
