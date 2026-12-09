// Dev tool: print one table's full event history with block timestamps.
//   node scripts/table-events.ts <tableId> [chainId]
import { createPublicClient, http } from "viem"
import { diceTableAbi } from "../src/config/abi.ts"
import { networkFor } from "../src/config/network.ts"

const id = BigInt(process.argv[2] ?? 1)
const net = networkFor(Number(process.argv[3] ?? 31337), process.env.RPC_URL)
const pub = createPublicClient({ chain: net.viemChain, transport: http(net.rpcUrl) })
const t = await pub.readContract({ address: net.deployment!.game, abi: diceTableAbi, functionName: "getTable", args: [id] })
const logs = await pub.getContractEvents({ address: net.deployment!.game, abi: diceTableAbi, fromBlock: t.createdBlock })
let start: bigint | undefined
for (const l of logs) {
  const a = l.args as Record<string, unknown>
  if (a.tableId !== id) continue
  const ts = (await pub.getBlock({ blockNumber: l.blockNumber })).timestamp
  start ??= ts
  const { tableId: _t, handles: _h, cfg: _c, resultHandle: _r, ...rest } = a
  console.log(`+${ts - start}s`.padStart(7), l.eventName.padEnd(22), JSON.stringify(rest, (_, v) => (typeof v === "bigint" ? Number(v) : v)))
}
