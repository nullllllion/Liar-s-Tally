import { useEffect, useRef } from "react"
import { useReadContract } from "wagmi"
import type { Address, Hex } from "viem"
import { diceTableAbi } from "../config/abi.ts"
import { API_BASE, deployment, net } from "../env.ts"
import { Phase } from "../config/network.ts"

export const GAME = deployment?.game as Address
export const TOKEN = deployment?.token as Address
export const FAUCET = deployment?.faucet as Address

export type TableData = NonNullable<ReturnType<typeof useTable>["data"]>

export function useTable(id: bigint | undefined, live = true) {
  return useReadContract({
    address: GAME,
    abi: diceTableAbi,
    functionName: "getTable",
    args: id === undefined ? undefined : [id],
    query: { enabled: id !== undefined && !!GAME, refetchInterval: live ? 2000 : false },
  })
}

export function useDiceHandles(id: bigint | undefined, player: Address | undefined, round: number | undefined) {
  return useReadContract({
    address: GAME,
    abi: diceTableAbi,
    functionName: "diceOf",
    args: id === undefined || !player ? undefined : [id, player],
    // Keyed by round so a new roll refetches immediately.
    scopeKey: `dice-${id}-${player}-${round}`,
    query: { enabled: id !== undefined && !!player && round !== undefined && round > 0 },
  })
}

export async function api<T = { ok: boolean; result?: string; error?: string; seated?: string[] }>(path: string, body: unknown): Promise<T> {
  const r = await fetch(`${API_BASE}/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  return r.json() as Promise<T>
}

/**
 * While a table waits on a bot move or a public decryption, nudge the keeper. Purely a convenience: every step it
 * performs can also be done by the player from the UI.
 */
export function useKeeperPulse(id: bigint | undefined, active: boolean) {
  const inFlight = useRef(false)
  useEffect(() => {
    if (id === undefined || !active) return
    const run = () => {
      if (inFlight.current) return
      inFlight.current = true
      api("tick", { tableId: id.toString() })
        .catch(() => undefined)
        .finally(() => (inFlight.current = false))
    }
    run()
    const t = setInterval(run, net.isLocal ? 1500 : 4000)
    return () => clearInterval(t)
  }, [id, active])
}

export const isWaitingPhase = (phase: number) => phase === Phase.PaymentCheck || phase === Phase.Revealing

export const short = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "")
export const explorerTx = (h?: Hex | string) => (net.explorer && h ? `${net.explorer}/tx/${h}` : undefined)
export const explorerAddr = (a?: string) => (net.explorer && a ? `${net.explorer}/address/${a}` : undefined)
export const fmtUsd = (base: bigint) => {
  const whole = base / 1_000_000n
  const frac = (base % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "")
  return frac ? `${whole}.${frac}` : `${whole}`
}

const FRIENDLY: Record<string, string> = {
  NotYourTurn: "It is not your turn.",
  InvalidBid: "That bid does not beat the current one.",
  NoBidToChallenge: "There is no bid to challenge yet.",
  AlreadySeated: "You are already at this table.",
  NotEnoughPlayers: "At least two players are needed.",
  DeadlineNotReached: "The clock has not run out yet.",
  CoolingDown: "The faucet gives tokens once per hour per wallet.",
  WrongPhase: "The table moved on. Refreshing.",
  NotSeated: "You are not seated at this table.",
}

export function friendlyError(e: unknown): string {
  const err = e as { shortMessage?: string; message?: string; cause?: { data?: { errorName?: string } } }
  const name = err?.cause?.data?.errorName
  if (name && FRIENDLY[name]) return FRIENDLY[name]
  const msg = err?.shortMessage ?? err?.message ?? String(e)
  for (const [k, v] of Object.entries(FRIENDLY)) if (msg.includes(k)) return v
  if (/User rejected|denied/i.test(msg)) return "You rejected the request in your wallet."
  return msg.split("\n")[0].slice(0, 180)
}
