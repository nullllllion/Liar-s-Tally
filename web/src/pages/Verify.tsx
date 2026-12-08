import { useState } from "react"
import { usePublicClient, useReadContracts } from "wagmi"
import { useZamaSDK } from "@zama-fhe/react-sdk"
import type { Address, Hex } from "viem"
import { aclAbi, kmsVerifierAbi } from "../config/token-abi.ts"
import { net } from "../env.ts"
import { useTableEvents, type GameEvent } from "../lib/events.ts"
import { explorerTx, useTable } from "../lib/game.ts"
import { go } from "../lib/router.ts"

type Check = { handle: Hex; what: string; onchain: number; tx: Hex; status: "idle" | "checking" | "ok" | "bad"; detail?: string }

/**
 * Re-verifies a finished (or running) game from the viewer's own browser:
 *  1. every die handle ever rolled is still not publicly decryptable,
 *  2. every revealed value is re-fetched from the KMS and its signatures are checked against the onchain verifier,
 *  3. the re-fetched value matches what the contract acted on.
 */
export function VerifyPage({ id }: { id: bigint }) {
  const table = useTable(id, false)
  const events = useTableEvents(id, table.data?.createdBlock, false)
  const ev = events.data ?? []

  const diceHandles = ev.filter((e) => e.name === "DiceRolled").flatMap((e) => e.args.handles as Hex[])
  const acl = net.fheChain.aclContractAddress as Address
  const pub = useReadContracts({
    contracts: diceHandles.map((h) => ({ address: acl, abi: aclAbi, functionName: "isAllowedForDecryption" as const, args: [h] as const })),
    query: { enabled: diceHandles.length > 0 },
  })
  const publicDice = pub.data?.filter((r) => r.result === true).length

  const reveals = collectReveals(ev)
  const [checks, setChecks] = useState<Check[]>([])
  const sdk = useZamaSDK()
  const client = usePublicClient()

  const verifyAll = async () => {
    const list: Check[] = reveals.map((r) => ({ ...r, status: "checking" }))
    setChecks([...list])
    for (const c of list) {
      try {
        const r = await sdk.decryption.decryptPublicValues([c.handle])
        const v = r.clearValues[c.handle]
        const value = typeof v === "boolean" ? (v ? 1 : 0) : Number(v)
        const { result } = await client!.simulateContract({
          address: net.fheChain.kmsContractAddress as Address,
          abi: kmsVerifierAbi,
          functionName: "verifyDecryptionEIP712KMSSignatures",
          args: [[c.handle], r.abiEncodedClearValues, r.decryptionProof],
        })
        c.status = result && value === c.onchain ? "ok" : "bad"
        c.detail = `KMS value ${value}, contract used ${c.onchain}, signatures ${result ? "valid" : "INVALID"}`
      } catch (e) {
        c.status = "bad"
        c.detail = String((e as Error)?.message ?? e).split("\n")[0].slice(0, 160)
      }
      setChecks([...list])
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <button className="font-bold text-muted hover:text-ink" onClick={() => go(`table/${id}`)}>← Table {id.toString()}</button>
      <h1 className="mt-2 text-center font-display text-4xl font-semibold">Verify table {id.toString()}</h1>
      <p className="mt-2 text-center text-muted">Rechecked in your browser. No trust in this site needed.</p>

      <section className="card mt-6 p-5">
        <h2 className="font-display text-xl font-semibold">1. No die was ever made public</h2>
        <p className="mt-1 text-sm text-muted">Every die handle from every round, checked against the ACL contract.</p>
        <p className="mt-3 text-lg">
          {diceHandles.length === 0 ? "No dice rolled yet." : publicDice === undefined ? "Checking…" : (
            <span className={publicDice === 0 ? "text-ok" : "text-bad"}>{publicDice === 0 ? "✓" : "✗"} {diceHandles.length - publicDice} of {diceHandles.length} dice still private.</span>
          )}
        </p>
      </section>

      <section className="card mt-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-xl font-semibold">2. Every verdict has a valid KMS proof</h2>
          <button className="btn btn-primary btn-sm" onClick={verifyAll} disabled={reveals.length === 0 || checks.some((c) => c.status === "checking")}>Re-verify all {reveals.length}</button>
        </div>
        <p className="mt-1 text-sm text-muted">Fetches each public decryption again from the threshold KMS and checks its signatures with the onchain KMSVerifier (an eth_call, no gas).</p>
        <ul className="mt-3 divide-y divide-line text-sm">
          {reveals.map((r, i) => {
            const c = checks[i]
            return (
              <li key={r.handle} className="py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{r.what}</span>
                  <span className="text-muted">→ {r.onchain}</span>
                  {explorerTx(r.tx) && <a className="text-xs" href={explorerTx(r.tx)} target="_blank" rel="noreferrer">tx ↗</a>}
                  <span className="ml-auto">{!c ? "" : c.status === "checking" ? "checking…" : c.status === "ok" ? <span className="text-ok">✓ verified</span> : <span className="text-bad">✗ failed</span>}</span>
                </div>
                <p className="mt-0.5 break-all font-mono text-[11px] text-muted">{r.handle}</p>
                {c?.detail && <p className="text-xs text-muted">{c.detail}</p>}
              </li>
            )
          })}
          {reveals.length === 0 && <li className="py-2 text-muted">Nothing has been revealed yet.</li>}
        </ul>
      </section>

      <section className="card mt-4 p-5 text-sm leading-relaxed">
        <h2 className="font-display text-xl font-semibold">3. How dice are made, and what you trust</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-muted">
          <li>Each die is <code>FHE.randEuint32(2^30)</code> scaled with <code>(r × 3) {">>"} 29</code> to a face. Every face has probability 1/6 within about 1e-9.</li>
          <li>Dice are rolled for everyone at once, inside the transaction that starts a round, after seats and stakes are locked. Nobody can see a value before the round is fixed, so nobody can grind it.</li>
          <li>The random seed is public (the protocol emits it). The value depends on a key held in shares by the KMS, so nobody can predict it.</li>
          <li>Dice privacy needs at most 4 of the 13 KMS nodes to collude. A false verdict would need 7 of 13 signers to lie. Our contract has no owner and no function that can reveal a die.</li>
        </ul>
      </section>
    </div>
  )
}

function collectReveals(ev: GameEvent[]) {
  const out: Omit<Check, "status">[] = []
  for (const e of ev) {
    if (e.name === "PaymentCheckRequested") {
      const done = ev.find((x) => x.name === "PaymentChecked")
      if (done) out.push({ handle: e.args.allPaidHandle as Hex, what: "Payment check (all buy-ins arrived?)", onchain: done.args.allPaid ? 1 : 0, tx: done.tx })
    }
    if (e.name === "ChallengeMade") {
      const done = ev.find((x) => x.name === "ChallengeResolved" && x.args.round === e.args.round)
      if (done) out.push({ handle: e.args.resultHandle as Hex, what: `Round ${e.args.round}: ${e.args.quantity} × ${e.args.face} challenged`, onchain: Number(done.args.revealed), tx: done.tx })
    }
  }
  return out
}
