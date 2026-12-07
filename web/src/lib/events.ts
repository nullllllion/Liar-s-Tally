import { useQuery } from "@tanstack/react-query"
import { usePublicClient } from "wagmi"
import type { Hex } from "viem"
import { diceTableAbi } from "../config/abi.ts"
import { GAME } from "./game.ts"

export type GameEvent = {
  name: string
  args: Record<string, unknown>
  block: bigint
  tx: Hex
  logIndex: number
}

const CHUNK = 9_000n // public RPCs refuse very wide log ranges

/** Every event of one table, oldest first. Reads from the table's creation block in bounded chunks. */
export function useTableEvents(id: bigint | undefined, createdBlock: bigint | undefined, live: boolean) {
  const client = usePublicClient()
  return useQuery({
    queryKey: ["table-events", GAME, id?.toString(), createdBlock?.toString()],
    enabled: id !== undefined && createdBlock !== undefined && !!client,
    refetchInterval: live ? 4000 : false,
    queryFn: async (): Promise<GameEvent[]> => {
      const latest = await client!.getBlockNumber()
      const out: GameEvent[] = []
      for (let from = createdBlock!; from <= latest; from += CHUNK) {
        const to = from + CHUNK - 1n < latest ? from + CHUNK - 1n : latest
        const logs = await client!.getContractEvents({ address: GAME, abi: diceTableAbi, fromBlock: from, toBlock: to })
        for (const l of logs) {
          const args = (l.args ?? {}) as Record<string, unknown>
          if (args.tableId !== id) continue
          out.push({ name: l.eventName, args, block: l.blockNumber, tx: l.transactionHash, logIndex: l.logIndex })
        }
        if (out.some((e) => e.name === "GameFinished" || e.name === "TableCancelled")) break
      }
      return out
    },
  })
}
