import { useState } from "react"
import { useBalance, useConnection, useReadContract, useReadContracts } from "wagmi"
import { useConfidentialBalance, useEncrypt, useGrantPermit, useHasPermit } from "@zama-fhe/react-sdk"
import type { Address } from "viem"
import { chipFaucetAbi, diceTableAbi } from "../config/abi.ts"
import { Phase } from "../config/network.ts"
import { net } from "../env.ts"
import { TxStatus } from "../components/Chrome.tsx"
import { createTable, joinTable, type TableConfig } from "../lib/actions.ts"
import { FAUCET, GAME, TOKEN, api, fmtUsd, friendlyError } from "../lib/game.ts"
import { go } from "../lib/router.ts"
import { useTx } from "../lib/useTx.ts"

const BUY_IN = 10_000_000n
const base: TableConfig = { buyIn: 0n, maxPlayers: 2, dicePerPlayer: 2, turnTimeout: 120, onesWild: true, revealCount: false }

export function Lobby() {
  const { address, isConnected, chainId } = useConnection()
  const ready = isConnected && chainId === net.chainId
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center gap-6 px-4 py-10 text-center">
      <h1 className="font-display text-4xl font-semibold">Play</h1>
      {ready ? (
        <>
          <Setup me={address!} />
          <QuickPlay me={address!} />
          <MoreOptions me={address!} />
        </>
      ) : (
        <p className="text-xl text-muted">{isConnected ? `Switch to ${net.viemChain.name} to play.` : "Connect a wallet to play."}</p>
      )}
      <OpenTables />
    </div>
  )
}

function useStartGame(me: Address) {
  const tx = useTx()
  const encrypt = useEncrypt()
  const [step, setStep] = useState<string>()
  const [error, setError] = useState<string>()
  const start = async (cfg: TableConfig, bots: number) => {
    setError(undefined)
    try {
      setStep("Creating table…")
      const id = await createTable(tx, cfg)
      setStep(cfg.buyIn > 0n ? "Encrypting your buy-in…" : "Sitting down…")
      await joinTable(tx, encrypt.mutateAsync, id, cfg.buyIn, me)
      if (bots > 0) {
        setStep(bots > 1 ? "Seating bots…" : "Seating a bot…")
        const r = await api("seat-bots", { tableId: id.toString(), count: bots })
        if (!r.ok) throw new Error(`Bots could not sit down: ${r.error}`)
      }
      setStep(undefined)
      go(`table/${id}`)
    } catch (e) {
      setStep(undefined)
      setError(friendlyError(e))
    }
  }
  return { start, step, error, tx }
}

function Progress({ g }: { g: ReturnType<typeof useStartGame> }) {
  if (!g.step && !g.error && g.tx.stage === "idle") return null
  return (
    <div className="flex flex-col items-center gap-2">
      {g.step && <p className="font-bold text-info" role="status">{g.step}</p>}
      <TxStatus stage={g.tx.stage} label={g.tx.label} error={g.tx.error} />
      {g.error && <p className="text-bad">{g.error}</p>}
    </div>
  )
}

function QuickPlay({ me }: { me: Address }) {
  const g = useStartGame(me)
  const [staked, setStaked] = useState(false)
  return (
    <section className="card flex w-full flex-col items-center gap-5 px-5 py-7">
      <Segmented value={staked ? "staked" : "free"} options={[["free", "Free"], ["staked", `${fmtUsd(BUY_IN)} cUSDT`]]} onChange={(v) => setStaked(v === "staked")} label="Stake" />
      <button className="btn btn-primary btn-lg" disabled={!!g.step} onClick={() => g.start({ ...base, buyIn: staked ? BUY_IN : 0n }, 1)}>
        Play vs bot
      </button>
      <p className="text-sm text-muted">2 dice each · ones wild</p>
      <Progress g={g} />
    </section>
  )
}

function MoreOptions({ me }: { me: Address }) {
  const g = useStartGame(me)
  const [cfg, setCfg] = useState<TableConfig>({ ...base, maxPlayers: 3, dicePerPlayer: 5 })
  const set = (patch: Partial<TableConfig>) => setCfg({ ...cfg, ...patch })
  return (
    <details className="card w-full p-5 text-left [&_summary]:list-none">
      <summary className="cursor-pointer text-center font-display text-xl font-semibold">More options</summary>
      <div className="mt-5 flex flex-col items-center gap-3">
        <button className="btn btn-ghost" disabled={!!g.step} onClick={() => g.start({ ...base, maxPlayers: 4, dicePerPlayer: 3 }, 3)}>
          4 players vs 3 bots
        </button>
      </div>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <Field label={`Players: ${cfg.maxPlayers}`}>
          <input type="range" min={2} max={6} value={cfg.maxPlayers} onChange={(e) => set({ maxPlayers: Number(e.target.value) })} className="w-full accent-[var(--color-accent)]" />
        </Field>
        <Field label={`Dice each: ${cfg.dicePerPlayer}`}>
          <input type="range" min={1} max={5} value={cfg.dicePerPlayer} onChange={(e) => set({ dicePerPlayer: Number(e.target.value) })} className="w-full accent-[var(--color-accent)]" />
        </Field>
        <Field label="Stake">
          <Segmented value={cfg.buyIn === 0n ? "free" : "staked"} options={[["free", "Free"], ["staked", `${fmtUsd(BUY_IN)} cUSDT`]]} onChange={(v) => set({ buyIn: v === "free" ? 0n : BUY_IN })} label="Custom stake" />
        </Field>
        <Field label="Reveal">
          <Segmented value={cfg.revealCount ? "count" : "verdict"} options={[["verdict", "Verdict"], ["count", "Count"]]} onChange={(v) => set({ revealCount: v === "count" })} label="Reveal" />
        </Field>
        <Field label="Ones">
          <Segmented value={cfg.onesWild ? "wild" : "plain"} options={[["wild", "Wild"], ["plain", "Normal"]]} onChange={(v) => set({ onesWild: v === "wild" })} label="Ones" />
        </Field>
        <Field label={`Turn clock: ${cfg.turnTimeout}s`}>
          <input type="range" min={60} max={600} step={30} value={cfg.turnTimeout} onChange={(e) => set({ turnTimeout: Number(e.target.value) })} className="w-full accent-[var(--color-accent)]" />
        </Field>
      </div>
      <p className="mt-3 text-center text-sm text-muted">Count leaks more than verdict at small tables.</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <button className="btn btn-primary" disabled={!!g.step} onClick={() => g.start(cfg, 0)}>Create & invite</button>
        <button className="btn btn-ghost" disabled={!!g.step} onClick={() => g.start(cfg, cfg.maxPlayers - 1)}>Fill with bots</button>
      </div>
      <div className="mt-4"><Progress g={g} /></div>
    </details>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-bold">
      <span className="text-muted">{label}</span>
      {children}
    </label>
  )
}

function Segmented({ value, options, onChange, label }: { value: string; options: [string, string][]; onChange: (v: string) => void; label: string }) {
  return (
    <div className="flex rounded-full border-[1.5px] border-edge p-1" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button
          key={v}
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={`min-h-10 flex-1 whitespace-nowrap rounded-full px-4 font-display text-base font-semibold ${value === v ? "bg-accent text-accent-ink" : "text-muted hover:text-ink"}`}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

/** Only the steps still to do, as small chips. Hidden once everything is ready. */
function Setup({ me }: { me: Address }) {
  const eth = useBalance({ address: me, query: { refetchInterval: 10000 } })
  const permit = useHasPermit({ contractAddresses: [GAME, TOKEN] })
  const grant = useGrantPermit()
  const bal = useConfidentialBalance({ address: TOKEN, account: me }, { enabled: !!permit.data, refetchInterval: 8000 })
  const tx = useTx()
  const needEth = eth.data !== undefined && eth.data.value === 0n
  const needPermit = permit.data === false
  const lowChips = !!permit.data && bal.data !== undefined && bal.data < BUY_IN
  if (!needEth && !needPermit && !lowChips && tx.stage === "idle") return null
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex flex-wrap justify-center gap-2">
        {needEth &&
          (net.isLocal ? (
            <span className="chip">Fund the dev wallet</span>
          ) : (
            <a className="btn btn-ghost btn-sm" href="https://cloud.google.com/application/web3/faucet/ethereum/sepolia" target="_blank" rel="noreferrer">
              Get test ETH ↗
            </a>
          ))}
        {needPermit && (
          <button className="btn btn-ghost btn-sm" disabled={grant.isPending} onClick={() => grant.mutate([GAME, TOKEN])}>
            {grant.isPending ? "Check your wallet…" : "Sign permit"}
          </button>
        )}
        {lowChips && (
          <button className="btn btn-ghost btn-sm" disabled={tx.busy} onClick={() => tx.run("Get 100 cUSDT", { address: FAUCET, abi: chipFaucetAbi, functionName: "drip" }).catch(() => undefined)}>
            Get 100 cUSDT
          </button>
        )}
      </div>
      {needPermit && <p className="text-sm text-muted">One signature lets you see your dice.</p>}
      <TxStatus stage={tx.stage} label={tx.label} error={tx.error} />
    </div>
  )
}

function OpenTables() {
  const count = useReadContract({ address: GAME, abi: diceTableAbi, functionName: "tableCount", query: { refetchInterval: 5000, enabled: !!GAME } })
  const n = Number(count.data ?? 0n)
  const ids = Array.from({ length: Math.min(12, n) }, (_, i) => BigInt(n - i))
  const tables = useReadContracts({
    contracts: ids.map((id) => ({ address: GAME, abi: diceTableAbi, functionName: "getTable" as const, args: [id] as const })),
    query: { refetchInterval: 5000, enabled: ids.length > 0 },
  })
  const open = ids
    .map((id, i) => ({ id, t: tables.data?.[i]?.result }))
    .filter((x): x is { id: bigint; t: NonNullable<typeof x.t> } => !!x.t && Number(x.t.phase) <= Phase.Revealing)
    .slice(0, 6)
  if (!GAME) return <p className="text-bad">No deployment for {net.viemChain.name}.</p>
  if (open.length === 0) return null
  return (
    <section className="w-full">
      <h2 className="eyebrow mb-2">Live tables</h2>
      <ul className="card divide-y divide-line text-left">
        {open.map(({ id, t }) => (
          <li key={id.toString()} className="flex items-center gap-3 px-4 py-2.5">
            <span className="num font-display text-lg font-semibold">#{id.toString()}</span>
            <span className="num text-muted">
              {t.players.length}/{t.cfg.maxPlayers} · {t.cfg.buyIn === 0n ? "free" : `${fmtUsd(t.cfg.buyIn)} cUSDT`}
            </span>
            <button className="btn btn-ghost btn-sm ml-auto" onClick={() => go(`table/${id}`)}>
              {Number(t.phase) === Phase.Open ? "Join" : "Watch"}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
