import { useState } from "react"
import { useReadContracts } from "wagmi"
import { useZamaSDK } from "@zama-fhe/react-sdk"
import type { Address, Hex } from "viem"
import { aclAbi } from "../config/token-abi.ts"
import { net } from "../env.ts"
import { GAME } from "../lib/game.ts"

type Hand = { player: Address; handles: readonly Hex[] }

/**
 * Live view of the ACL: for every die in play, which addresses the protocol would let decrypt it. Then a real attempt
 * to decrypt an opponent's die with your own wallet, so you can watch the relayer refuse.
 */
export function PrivacyXray({ hands, me, names }: { hands: Hand[]; me?: Address; names: (a: Address) => string }) {
  const acl = net.fheChain.aclContractAddress as Address
  const viewers: Address[] = [...hands.map((h) => h.player), GAME]
  const cells = hands.flatMap((h) => h.handles.map((handle) => ({ owner: h.player, handle })))

  const reads = useReadContracts({
    contracts: cells.flatMap((c) => [
      ...viewers.map((v) => ({ address: acl, abi: aclAbi, functionName: "isAllowed" as const, args: [c.handle, v] as const })),
      { address: acl, abi: aclAbi, functionName: "isAllowedForDecryption" as const, args: [c.handle] as const },
    ]),
    query: { enabled: cells.length > 0, refetchInterval: 6000 },
  })
  const per = viewers.length + 1
  const value = (row: number, col: number) => reads.data?.[row * per + col]?.result as boolean | undefined

  const sdk = useZamaSDK()
  const [peek, setPeek] = useState<{ state: "idle" | "trying" | "refused" | "leaked"; msg?: string }>({ state: "idle" })
  const target = cells.find((c) => c.owner !== me)
  const tryPeek = async () => {
    if (!target) return
    setPeek({ state: "trying" })
    try {
      const r = await sdk.decryption.decryptValues([{ encryptedValue: target.handle, contractAddress: GAME }])
      setPeek({ state: "leaked", msg: `Decrypted ${String(r[target.handle])}. This should never happen.` })
    } catch (e) {
      const raw = String((e as Error)?.message ?? e).split("\n")[0]
      const msg = /not entitled/i.test(raw) ? `the relayer says your account "is not entitled to decrypt" ${names(target.owner)}'s die.` : raw.slice(0, 200)
      setPeek({ state: "refused", msg })
    }
  }

  return (
    <section className="card p-5" aria-labelledby="xray-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="xray-title" className="font-display text-xl font-semibold">Who can read each die</h3>
        <span className="text-sm text-muted" title={acl}>Live from the chain</span>
      </div>
      <p className="mt-1 text-muted">Only its owner. The game computes on it but cannot reveal it.</p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[480px] text-left text-sm">
          <thead className="text-muted">
            <tr>
              <th className="py-1 pr-2 font-medium">Die (handle)</th>
              {viewers.map((v) => (
                <th key={v} className="px-1 py-1 font-medium">{v === GAME ? "Game" : names(v)}</th>
              ))}
              <th className="px-1 py-1 font-medium">Public</th>
            </tr>
          </thead>
          <tbody>
            {cells.map((c, row) => (
              <tr key={c.handle} className="border-t border-line">
                <td className="py-1 pr-2 font-mono text-[11px]" title={c.handle}>
                  {names(c.owner)} · {c.handle.slice(0, 10)}…
                </td>
                {[...viewers.map((_, col) => col), viewers.length].map((col) => {
                  const v = value(row, col)
                  return (
                    <td key={col} className="px-1 py-1">
                      {v === undefined ? <span className="text-muted">…</span> : v ? <span className="text-ok" aria-label="allowed">✓</span> : <span className="text-bad" aria-label="denied">✗</span>}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {target && me && (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <button className="btn btn-ghost shrink-0 whitespace-nowrap text-sm" onClick={tryPeek} disabled={peek.state === "trying"}>
            {peek.state === "trying" ? "Asking the relayer…" : `Try to peek at ${names(target.owner)}'s die`}
          </button>
          {peek.state === "refused" && <p className="min-w-0 text-sm text-ok">Refused, as it should be: <span className="text-muted">{peek.msg}</span></p>}
          {peek.state === "leaked" && <p className="text-sm text-bad">{peek.msg}</p>}
        </div>
      )}
    </section>
  )
}
