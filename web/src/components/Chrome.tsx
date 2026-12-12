import { useConnect, useConnection, useConnectors, useDisconnect, useSwitchChain } from "wagmi"
import { useConfidentialBalance, useHasPermit } from "@zama-fhe/react-sdk"
import { net } from "../env.ts"
import { GAME, TOKEN, fmtUsd, short } from "../lib/game.ts"
import { go } from "../lib/router.ts"

export function Header() {
  const { address, chainId, isConnected } = useConnection()
  const connectors = useConnectors()
  const { mutate: connect, isPending } = useConnect()
  const { mutate: disconnect } = useDisconnect()
  const { mutate: switchChain } = useSwitchChain()
  const wrongChain = isConnected && chainId !== net.chainId

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-bg/85 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-2.5 sm:gap-5">
        <button className="flex shrink-0 items-center gap-2 whitespace-nowrap font-display text-xl font-semibold" onClick={() => go("")}>
          <img src="/favicon.svg" alt="" width={28} height={28} />
          Liar's Tally
        </button>
        <nav className="hidden gap-5 font-bold text-muted sm:flex">
          <button onClick={() => go("lobby")} className="hover:text-ink">Play</button>
          <button onClick={() => go("how")} className="hover:text-ink">Rules</button>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {isConnected && !wrongChain && <Balance address={address!} />}
          {wrongChain ? (
            <button className="btn btn-danger btn-sm" onClick={() => switchChain({ chainId: net.chainId })}>Switch network</button>
          ) : isConnected ? (
            <button className="btn btn-ghost btn-sm num" onClick={() => disconnect()} title="Disconnect">{short(address)}</button>
          ) : (
            // Hide the generic injected connector when a wallet announced itself (EIP-6963), or MetaMask shows twice.
            connectors.filter((c) => c.id !== "injected" || !connectors.some((o) => o.type === "injected" && o.id !== "injected")).slice(0, 2).map((c) => (
              <button key={c.uid} className="btn btn-primary btn-sm whitespace-nowrap" disabled={isPending} onClick={() => connect({ connector: c })}>
                {c.type === "mock" ? "Dev wallet" : "Connect"}
              </button>
            ))
          )}
        </div>
      </div>
    </header>
  )
}

function Balance({ address }: { address: `0x${string}` }) {
  const permit = useHasPermit({ contractAddresses: [GAME, TOKEN] })
  const bal = useConfidentialBalance({ address: TOKEN, account: address }, { enabled: !!permit.data, refetchInterval: 8000 })
  if (!permit.data) return <span className="chip hidden sm:inline-flex" title="Encrypted. Sign once to see it.">🔒 cUSDT</span>
  return <span className="chip num hidden sm:inline-flex" title="Decrypted only in this browser">{bal.data === undefined ? "…" : fmtUsd(bal.data)} cUSDT</span>
}

export function Footer() {
  return (
    <footer className="mt-16 border-t border-line">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-1 px-4 py-6 text-center text-sm text-muted">
        <p>This project is not audited, endorsed or operated by Zama. Use at your own risk.</p>
        {net.explorer && (
          <a href={`${net.explorer}/address/${GAME}`} target="_blank" rel="noreferrer">Contract ↗</a>
        )}
      </div>
    </footer>
  )
}

export function TxStatus({ stage, label, error }: { stage: string; label: string; error?: string }) {
  if (stage === "idle" || stage === "done") return null
  const text = stage === "wallet" ? `Confirm “${label}” in your wallet` : stage === "mining" ? "Waiting for the next block…" : error ?? "Something went wrong."
  return (
    <div role="status" className={`mx-auto w-fit max-w-full rounded-full border px-4 py-1.5 text-center text-sm font-semibold ${stage === "error" ? "border-bad/60 bg-bad/10 text-bad" : "border-info/50 bg-info/10 text-info"}`}>
      {text}
    </div>
  )
}
