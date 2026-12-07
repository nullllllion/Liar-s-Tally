import { useCallback, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { usePublicClient, useWriteContract } from "wagmi"
import type { Abi, Address, TransactionReceipt } from "viem"
import { friendlyError } from "./game.ts"

export type TxStage = "idle" | "wallet" | "mining" | "done" | "error"
export type WriteParams = { address: Address; abi: Abi | readonly unknown[]; functionName: string; args?: readonly unknown[] }

/** Runs a contract write and reports which wait the player is in: their wallet, or the next block. */
export function useTx() {
  const { mutateAsync } = useWriteContract()
  const client = usePublicClient()
  const queryClient = useQueryClient()
  const [stage, setStage] = useState<TxStage>("idle")
  const [label, setLabel] = useState("")
  const [error, setError] = useState<string>()

  const run = useCallback(
    async (what: string, params: WriteParams): Promise<TransactionReceipt> => {
      setLabel(what)
      setError(undefined)
      setStage("wallet")
      try {
        const hash = await mutateAsync(params as never)
        setStage("mining")
        const r = await client!.waitForTransactionReceipt({ hash })
        if (r.status !== "success") throw new Error("The transaction reverted.")
        // Refresh what is on screen before reporting success, so the UI never offers a move that just happened.
        await queryClient.invalidateQueries()
        setStage("done")
        return r
      } catch (e) {
        setStage("error")
        setError(friendlyError(e))
        throw e
      }
    },
    [mutateAsync, client, queryClient],
  )

  const reset = useCallback(() => {
    setStage("idle")
    setError(undefined)
  }, [])

  return { run, stage, label, error, reset, busy: stage === "wallet" || stage === "mining" }
}
