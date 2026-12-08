import { Suspense, lazy, useEffect, useMemo, useState, type ReactNode } from "react"
import { useConnection, useReadContracts } from "wagmi"
import { useDecryptPublicValues, useEncrypt } from "@zama-fhe/react-sdk"
import type { Address, Hex } from "viem"
import { diceTableAbi } from "../config/abi.ts"
import { Phase } from "../config/network.ts"
import { net } from "../env.ts"
import { Cup, Die, HiddenDie } from "../components/Dice.tsx"
import { TxStatus } from "../components/Chrome.tsx"
import { PrivacyXray } from "../components/PrivacyXray.tsx"
import { finalizePending, joinTable } from "../lib/actions.ts"
import { useTableEvents, type GameEvent } from "../lib/events.ts"
import { GAME, api, fmtUsd, isWaitingPhase, short, useKeeperPulse, useTable, type TableData } from "../lib/game.ts"
import { BOTS, BOT_NAMES, playerColor } from "../lib/players.ts"
import { go } from "../lib/router.ts"
import { useMyDice } from "../lib/useMyDice.ts"
import { useTx } from "../lib/useTx.ts"
import { isValidRaise, legalRaises, type Bid } from "../game/rules.ts"
import { bidOdds } from "../game/strategy.ts"
import type { SceneProps } from "../three/TableScene.tsx"

// three.js is about 1 MB, so the 3D room only downloads when a table page opens.
const TableScene = lazy(() => import("../three/TableScene.tsx"))

function useNow() {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000)
    return () => clearInterval(t)
  }, [])
  return now
}

function hasWebGL() {
  try {
    const c = document.createElement("canvas")
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"))
  } catch {
    return false
  }
}

function readView(): "3d" | "2d" {
  try {
    return localStorage.getItem("table-view") === "2d" ? "2d" : "3d"
  } catch {
    return "3d"
  }
}

type Names = (a: Address | string) => string

export function TablePage({ id }: { id: bigint }) {
  const { address, chainId, isConnected } = useConnection()
  const table = useTable(id)
  const t = table.data
  const phase = t ? Number(t.phase) : 0
  const live = phase !== Phase.Finished && phase !== Phase.Cancelled
  const events = useTableEvents(id, t?.createdBlock, live)
  const tx = useTx()
  const now = useNow()
  const [view, setView] = useState(readView)
  const webgl = useMemo(hasWebGL, [])
  const show3d = view === "3d" && webgl

  const seat = address && t ? t.players.findIndex((p) => p.toLowerCase() === address.toLowerCase()) : -1
  const myTurn = phase === Phase.Bidding && seat >= 0 && Number(t?.turn) === seat
  useKeeperPulse(id, isWaitingPhase(phase) || (phase === Phase.Bidding && !myTurn))

  const names = useMemo<Names>(() => {
    const labels = new Map<string, string>()
    t?.players.forEach((p, i) => {
      const lower = p.toLowerCase()
      const bot = BOTS.indexOf(lower)
      labels.set(lower, address && lower === address.toLowerCase() ? "You" : bot >= 0 ? (BOT_NAMES[bot] ?? `Bot ${bot + 1}`) : `Player ${i + 1}`)
    })
    return (a) => labels.get(a.toLowerCase()) ?? short(a)
  }, [t?.players, address])

  const toggleView = () => {
    const next = show3d ? "2d" : "3d"
    setView(next)
    try {
      localStorage.setItem("table-view", next)
    } catch {
      // Storage can be blocked. The choice then lasts for this visit only.
    }
  }

  if (table.isLoading) return <Centered>Loading table…</Centered>
  if (!t || phase === Phase.None) return <Centered>No table #{id.toString()} on {net.viemChain.name}.</Centered>

  const wrongChain = isConnected && chainId !== net.chainId
  const meta = [t.cfg.buyIn === 0n ? "Free" : `${fmtUsd(t.cfg.buyIn)} cUSDT`, `${t.cfg.dicePerPlayer} dice`, t.cfg.onesWild ? "ones wild" : "no wilds", t.cfg.revealCount ? "exact count" : ""]
    .filter(Boolean)
    .join(" · ")
  const evs = events.data ?? []

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-5">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <button className="justify-self-start font-bold text-muted hover:text-ink" onClick={() => go("lobby")}>← Lobby</button>
        <div className="text-center">
          <h1 className="num font-display text-2xl font-semibold">Table {id.toString()}</h1>
          <p className="text-sm text-muted">{meta}</p>
        </div>
        <div className="flex items-center gap-4 justify-self-end font-bold">
          {webgl && (
            <button className="text-muted hover:text-ink" onClick={toggleView} aria-label={show3d ? "Switch to the flat view" : "Switch to the 3D table"}>
              {show3d ? "2D" : "3D"}
            </button>
          )}
          <button className="text-info" onClick={() => go(`verify/${id}`)}>Verify</button>
        </div>
      </div>

      <TableStage id={id} t={t} names={names} seat={seat} phase={phase} events={evs} me={address} show3d={show3d} />

      {wrongChain ? (
        <Bar>
          <p className="text-xl">Switch to {net.viemChain.name} to play.</p>
        </Bar>
      ) : (
        <ActionBar id={id} t={t} phase={phase} seat={seat} me={address} tx={tx} now={now} names={names} events={evs} />
      )}
      <TxStatus stage={tx.stage} label={tx.label} error={tx.error} />
      <Drawers id={id} t={t} me={address} names={names} events={evs} seat={seat} phase={phase} defaultTab={!show3d && seat >= 0 ? "dice" : null} />
    </div>
  )
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="mx-auto max-w-xl px-4 py-24 text-center text-xl text-muted">{children}</div>
}

function Bar({ children }: { children: ReactNode }) {
  return <section className="card mx-auto flex w-full max-w-2xl flex-col items-center gap-4 px-5 py-6 text-center">{children}</section>
}

// ───────────────────────────── stage ─────────────────────────────

type StageProps = { id: bigint; t: TableData; names: Names; seat: number; phase: number; events: GameEvent[]; me?: Address; show3d: boolean }

/** The 3D game room, or the flat table (no WebGL, while three.js loads, or by choice). */
function TableStage({ id, t, names, seat, phase, events, me, show3d }: StageProps) {
  const dice = useMyDice(id, t.round, phase, me)
  if (!show3d) return <Felt t={t} names={names} seat={seat} phase={phase} />

  const last = lastChallenge(events)
  const freshVerdict = last && phase === Phase.Bidding && t.bidQuantity === 0 && Number(last.resolved.args.round) === t.round - 1
  const scene: SceneProps = {
    maxPlayers: t.cfg.maxPlayers,
    players: t.players.map((a, i) => ({ address: a, name: names(a), dice: Number(t.dice[i]), isBot: BOTS.includes(a.toLowerCase()) })),
    mySeat: seat,
    turn: phase === Phase.Bidding ? Number(t.turn) : -1,
    phase,
    round: t.round,
    bid: phase === Phase.Bidding && t.bidQuantity > 0 ? { quantity: t.bidQuantity, face: t.bidFace, bidder: Number(t.bidder) } : null,
    revealing: phase === Phase.Revealing ? { challenger: Number(t.challenger), bidder: Number(t.bidder), quantity: t.bidQuantity, face: t.bidFace } : null,
    verdict: freshVerdict
      ? {
          stands: last.resolved.args.bidStands as boolean,
          loser: Number(last.resolved.args.loser),
          bidder: Number(last.made?.args.bidder),
          challenger: Number(last.made?.args.challenger),
          quantity: Number(last.made?.args.quantity),
          face: Number(last.made?.args.face),
          revealed: Number(last.resolved.args.revealed),
          exact: t.cfg.revealCount,
        }
      : null,
    winner: phase === Phase.Finished ? t.players.indexOf(t.winner) : -1,
    myDice: dice.faces,
    needPermit: !dice.hasPermit,
    onNeedPermit: dice.grantPermit,
    onesWild: t.cfg.onesWild,
  }

  return (
    <section aria-label="Table" className="relative h-[clamp(360px,60vh,620px)] overflow-hidden rounded-3xl border border-line bg-black">
      <Suspense fallback={<div className="grid h-full place-items-center text-muted">Setting the table…</div>}>
        <TableScene {...scene} />
      </Suspense>
    </section>
  )
}

/** Short caption for what is happening. Same wording as the 3D view. */
function caption(t: TableData, phase: number, seat: number, names: Names) {
  const turn = Number(t.turn)
  if (phase === Phase.Open) return "Waiting for players"
  if (phase === Phase.PaymentCheck) return "Checking buy-ins…"
  if (phase === Phase.Revealing) return "Liar!"
  if (phase === Phase.Finished) return `${names(t.winner)} ${names(t.winner) === "You" ? "win" : "wins"}!`
  if (phase === Phase.Cancelled) return "Table cancelled"
  return turn === seat ? "Your turn" : `${names(t.players[turn])}'s turn`
}

function Felt({ t, names, seat, phase }: { t: TableData; names: Names; seat: number; phase: number }) {
  return (
    <section className="felt flex flex-col items-center gap-6 rounded-3xl px-5 py-8" aria-label="Table">
      <div className="flex flex-wrap justify-center gap-6">
        {t.players.map((p, i) => (
          <Cup
            key={p}
            dice={Number(t.dice[i])}
            label={names(p)}
            color={playerColor(i)}
            active={phase === Phase.Bidding && Number(t.turn) === i}
            eliminated={phase >= Phase.Bidding && Number(t.dice[i]) === 0}
            shaking={phase === Phase.Revealing}
          />
        ))}
        {Array.from({ length: Math.max(0, t.cfg.maxPlayers - t.players.length) }).map((_, i) => (
          <div key={`empty-${i}`} className="flex h-[110px] w-[84px] items-center justify-center rounded-2xl border border-dashed border-white/25 text-sm text-white/60">
            Empty
          </div>
        ))}
      </div>
      <p className={`font-display text-2xl font-semibold ${phase === Phase.Revealing ? "shake text-bad" : ""}`}>{caption(t, phase, seat, names)}</p>
    </section>
  )
}

function lastChallenge(events: GameEvent[]) {
  const resolved = [...events].reverse().find((e) => e.name === "ChallengeResolved")
  if (!resolved) return undefined
  const made = [...events].reverse().find((e) => e.name === "ChallengeMade" && e.args.round === resolved.args.round)
  return { resolved, made }
}

// ───────────────────────────── action bar ─────────────────────────────

type BarProps = {
  id: bigint
  t: TableData
  phase: number
  seat: number
  me?: Address
  tx: ReturnType<typeof useTx>
  now: number
  names: Names
  events: GameEvent[]
}

/** The current bid, big. Re-keyed so a new bid pops in. */
function BigBid({ quantity, face, shake = false }: { quantity: number; face: number; shake?: boolean }) {
  return (
    <div key={`${quantity}-${face}`} className={`num flex items-center gap-3 font-display text-6xl font-semibold ${shake ? "shake" : "pop"}`} aria-label={`${quantity} times ${face}`}>
      {quantity}
      <span className="text-4xl text-muted">×</span>
      <Die face={face} size={60} />
    </div>
  )
}

function TimerBar({ left, total }: { left: number; total: number }) {
  const pct = Math.max(0, Math.min(1, left / total))
  return (
    <div className="h-1.5 w-56 overflow-hidden rounded-full bg-surface-2" role="timer" aria-label={`${Math.max(0, left)} seconds left`}>
      <div className={`h-full rounded-full transition-[width] duration-1000 ease-linear ${pct < 0.2 ? "bg-bad" : "bg-accent"}`} style={{ width: `${pct * 100}%` }} />
    </div>
  )
}

function ActionBar(p: BarProps) {
  const { id, t, phase, seat, me, tx, now, names } = p
  const encrypt = useEncrypt()
  const publicDecrypt = useDecryptPublicValues()
  const [encrypting, setEncrypting] = useState(false)
  const [botMsg, setBotMsg] = useState<string>()
  const seated = seat >= 0
  const timeLeft = Number(t.deadline) - now
  const name = (i: number) => names(t.players[i])
  const call = (label: string, functionName: string, args: readonly unknown[] = [id]) =>
    tx.run(label, { address: GAME, abi: diceTableAbi, functionName, args }).catch(() => undefined)

  const last = lastChallenge(p.events)
  const freshVerdict = last && phase === Phase.Bidding && t.bidQuantity === 0 && Number(last.resolved.args.round) === t.round - 1
  const verdict = freshVerdict ? (
    <span className={`chip ${last.resolved.args.bidStands ? "glow-ok border-ok text-ok" : "glow-bad border-bad text-bad"}`}>
      {last.resolved.args.bidStands ? "Bid stood" : "It was a lie"} · {name(Number(last.resolved.args.loser))} lost a die
    </span>
  ) : null

  if (!me) return <Bar><p className="text-xl text-muted">Connect a wallet to play.</p></Bar>

  if (phase === Phase.Open) {
    const addBots = async () => {
      setBotMsg("Seating bots…")
      const r = await api("seat-bots", { tableId: id.toString(), count: t.cfg.maxPlayers - t.players.length }).catch((e) => ({ ok: false, error: String(e) }))
      setBotMsg(r.ok ? undefined : `Bots could not sit: ${r.error}`)
    }
    return (
      <Bar>
        <p className="eyebrow">Waiting for players</p>
        <p className="num font-display text-6xl font-semibold">
          {t.players.length}
          <span className="text-4xl text-muted">/{t.cfg.maxPlayers}</span>
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          {!seated && (
            <button className="btn btn-primary" disabled={tx.busy || encrypting} onClick={() => joinTable(tx, encrypt.mutateAsync, id, t.cfg.buyIn, me, setEncrypting).catch(() => undefined)}>
              {encrypting ? "Encrypting…" : t.cfg.buyIn === 0n ? "Sit down" : `Sit down · ${fmtUsd(t.cfg.buyIn)} cUSDT`}
            </button>
          )}
          {seated && <button className="btn btn-primary" onClick={addBots} disabled={!!botMsg}>Add bots</button>}
          {seated && t.players.length >= 2 && <button className="btn btn-ghost" disabled={tx.busy} onClick={() => call("Start", "start")}>Start</button>}
          {seated && <button className="btn btn-ghost" disabled={tx.busy} onClick={() => call("Leave", "leave")}>Leave</button>}
        </div>
        {botMsg && <p className="text-muted">{botMsg}</p>}
      </Bar>
    )
  }

  if (isWaitingPhase(phase)) {
    const revealing = phase === Phase.Revealing
    const challenger = name(Number(t.challenger))
    return (
      <Bar>
        <p className="eyebrow">{revealing ? `${challenger} ${challenger === "You" ? "call" : "calls"} liar` : "Checking buy-ins"}</p>
        {revealing && <BigBid quantity={t.bidQuantity} face={t.bidFace} shake />}
        <p className="text-xl text-info">{revealing ? "Counting under encryption…" : "One encrypted yes or no…"}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <button className="btn btn-ghost btn-sm" disabled={tx.busy || publicDecrypt.isPending} onClick={() => finalizePending(tx, publicDecrypt.mutateAsync, id, phase, t.pending).catch(() => undefined)}>
            {publicDecrypt.isPending ? "Fetching proof…" : "Post proof"}
          </button>
          {timeLeft < 0 && (
            <button className="btn btn-danger btn-sm" onClick={() => call("Abandon", "abandon")}>Abandon & refund</button>
          )}
        </div>
      </Bar>
    )
  }

  if (phase === Phase.Bidding) {
    if (Number(t.turn) === seat) return <BidControls {...p} call={call} verdict={verdict} />
    const bidder = name(Number(t.bidder))
    return (
      <Bar>
        {verdict}
        {t.bidQuantity > 0 ? (
          <>
            <p className="eyebrow">{bidder} {bidder === "You" ? "bid" : "bids"}</p>
            <BigBid quantity={t.bidQuantity} face={t.bidFace} />
          </>
        ) : (
          <p className="eyebrow">Round {t.round}</p>
        )}
        <p className="text-xl">Waiting for {name(Number(t.turn))}</p>
        <TimerBar left={timeLeft} total={t.cfg.turnTimeout} />
        {timeLeft <= 0 && seated && (
          <button className="btn btn-danger" disabled={tx.busy} onClick={() => call("Claim timeout", "claimTimeout")}>Claim timeout</button>
        )}
      </Bar>
    )
  }

  if (phase === Phase.Finished) {
    return (
      <Bar>
        <p className="eyebrow">Winner</p>
        <p className="font-display text-4xl font-semibold text-accent">{names(t.winner)}</p>
        {t.cfg.buyIn > 0n && <p className="num text-muted">Pot {fmtUsd(t.cfg.buyIn * BigInt(t.players.length))} cUSDT</p>}
        <div className="flex flex-wrap justify-center gap-2">
          <button className="btn btn-primary" onClick={() => go("lobby")}>Play again</button>
          <button className="btn btn-ghost" onClick={() => go(`verify/${id}`)}>Verify</button>
        </div>
      </Bar>
    )
  }

  return (
    <Bar>
      <p className="eyebrow">Table cancelled</p>
      <p className="text-xl">Buy-ins refunded.</p>
      <button className="btn btn-primary" onClick={() => go("lobby")}>Play again</button>
    </Bar>
  )
}

function BidControls(p: BarProps & { call: (label: string, fn: string, args?: readonly unknown[]) => Promise<unknown>; verdict: ReactNode }) {
  const { id, t, me, tx, now, call, names } = p
  const diceInPlay = t.dice.reduce((a, b) => a + Number(b), 0)
  const current: Bid | null = t.bidQuantity > 0 ? { quantity: t.bidQuantity, face: t.bidFace } : null
  const raises = legalRaises(t.cfg.onesWild, diceInPlay, current)
  const [bid, setBid] = useState<Bid | undefined>(raises[0])
  useEffect(() => setBid(raises[0]), [t.bidQuantity, t.bidFace, t.round]) // eslint-disable-line react-hooks/exhaustive-deps

  const { faces } = useMyDice(id, t.round, Number(t.phase), me)
  const myDice = faces.filter((f): f is number => f !== undefined)
  const known = myDice.length === faces.length && faces.length > 0
  const odds = (b: Bid) => (known ? `${Math.round(bidOdds(b, { myDice, diceInPlay, onesWild: t.cfg.onesWild }) * 100)}%` : "?")
  const minFace = t.cfg.onesWild ? 2 : 1
  const valid = bid ? isValidRaise(t.cfg.onesWild, diceInPlay, current, bid) : false
  const bidder = current ? names(t.players[Number(t.bidder)]) : ""

  return (
    <Bar>
      {p.verdict}
      {current ? (
        <>
          <p className="eyebrow">{bidder} bids</p>
          <BigBid quantity={current.quantity} face={current.face} />
        </>
      ) : (
        <p className="eyebrow">Open the bidding</p>
      )}

      {bid ? (
        <div className="flex flex-wrap items-center justify-center gap-4">
          <div className="flex items-center gap-2" role="group" aria-label="Quantity">
            <button className="btn btn-ghost h-11 w-11 p-0 text-2xl" aria-label="Fewer" onClick={() => setBid({ ...bid, quantity: Math.max(1, bid.quantity - 1) })}>−</button>
            <span className="num w-10 font-display text-4xl font-semibold" aria-live="polite">{bid.quantity}</span>
            <button className="btn btn-ghost h-11 w-11 p-0 text-2xl" aria-label="More" onClick={() => setBid({ ...bid, quantity: Math.min(diceInPlay, bid.quantity + 1) })}>+</button>
          </div>
          <div className="flex gap-1.5" role="radiogroup" aria-label="Face">
            {[1, 2, 3, 4, 5, 6].filter((f) => f >= minFace).map((f) => (
              <button key={f} role="radio" aria-checked={bid.face === f} onClick={() => setBid({ ...bid, face: f })} className={`rounded-xl p-0.5 ${bid.face === f ? "" : "opacity-60 hover:opacity-100"}`}>
                <Die face={f} size={42} highlight={bid.face === f} />
              </button>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-muted">No higher bid left.</p>
      )}

      {/* Kept well apart: side-by-side play/discard buttons are a known misclick trap in card games. */}
      <div className="flex flex-wrap justify-center gap-x-10 gap-y-3">
        {bid && (
          <button className="btn btn-primary btn-lg" disabled={!valid || tx.busy} onClick={() => call(`Bid ${bid.quantity} × ${bid.face}`, "bid", [id, bid.quantity, bid.face])}>
            Bid {bid.quantity} × {bid.face}
          </button>
        )}
        {current && (
          <button className="btn btn-danger btn-lg" disabled={tx.busy} onClick={() => call("Call liar", "challenge")}>
            Call liar
          </button>
        )}
      </div>
      {bid && !valid && <p className="text-bad">Raise the count or the face.</p>}
      <div className="flex items-center gap-3">
        <TimerBar left={Number(t.deadline) - now} total={t.cfg.turnTimeout} />
        {bid && <span className="chip num" title="Chance your bid is true, from your dice">Odds {odds(bid)}</span>}
      </div>
    </Bar>
  )
}

// ───────────────────────────── drawers ─────────────────────────────

type DrawerKey = "dice" | "log" | "privacy"

function Drawers(p: { id: bigint; t: TableData; me?: Address; names: Names; events: GameEvent[]; seat: number; phase: number; defaultTab: DrawerKey | null }) {
  const [open, setOpen] = useState<DrawerKey | null>(p.defaultTab)
  const tabs: [DrawerKey, string][] = []
  if (p.seat >= 0) tabs.push(["dice", "Your dice"])
  tabs.push(["log", "Log"])
  if (p.phase >= Phase.Bidding) tabs.push(["privacy", "Privacy"])
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex flex-wrap justify-center gap-2">
        {tabs.map(([k, label]) => (
          <button
            key={k}
            className={`btn btn-ghost btn-sm ${open === k ? "border-accent text-accent" : ""}`}
            aria-expanded={open === k}
            aria-controls={`drawer-${k}`}
            onClick={() => setOpen(open === k ? null : k)}
          >
            {label}
          </button>
        ))}
      </div>
      {open && (
        <div id={`drawer-${open}`} className="w-full max-w-2xl">
          {open === "dice" && <MyDice id={p.id} t={p.t} me={p.me} />}
          {open === "log" && <History events={p.events} names={p.names} players={p.t.players} />}
          {open === "privacy" && <PrivacyPanel id={p.id} t={p.t} me={p.me} names={p.names} />}
        </div>
      )}
    </div>
  )
}

function MyDice({ id, t, me }: { id: bigint; t: TableData; me?: Address }) {
  const { handles: hs, faces, hasPermit, grantPermit, granting, decrypting, error } = useMyDice(id, t.round, Number(t.phase), me)
  return (
    <section className="card flex flex-col items-center gap-3 p-5 text-center">
      <div className="flex min-h-14 flex-wrap justify-center gap-3">
        {Number(t.phase) < Phase.Bidding && <p className="text-muted">Dice are rolled when the game starts.</p>}
        {Number(t.phase) >= Phase.Bidding && hs.length === 0 && <p className="text-muted">No dice left.</p>}
        {hs.length > 0 && !hasPermit && hs.map((h) => <HiddenDie key={h} size={52} />)}
        {hs.length > 0 && hasPermit && faces.map((f, i) => (f ? <Die key={hs[i]} face={f} size={56} roll wild={t.cfg.onesWild && f === 1} /> : <HiddenDie key={hs[i]} size={52} />))}
      </div>
      {hs.length > 0 && !hasPermit && (
        <button className="btn btn-primary" disabled={granting} onClick={grantPermit}>
          {granting ? "Check your wallet…" : "Reveal my dice"}
        </button>
      )}
      <p className="text-sm text-muted">{decrypting && hasPermit ? "Decrypting…" : error ? "Retrying decryption…" : "Only you can see these."}</p>
    </section>
  )
}

function History({ events, names, players }: { events: GameEvent[]; names: Names; players: readonly string[] }) {
  const seatName = (i: unknown) => (players[Number(i)] ? names(players[Number(i)]) : `Seat ${Number(i) + 1}`)
  const lines = events
    .slice(-12)
    .reverse()
    .map((e) => ({ key: `${e.tx}-${e.logIndex}`, text: describe(e, names, seatName) }))
    .filter((l) => l.text)
  return (
    <section className="card p-5">
      <ul className="space-y-1.5 text-left">
        {lines.length === 0 && <li className="text-center text-muted">Nothing yet.</li>}
        {lines.map((l) => (
          <li key={l.key}>{l.text}</li>
        ))}
      </ul>
    </section>
  )
}

function describe(e: GameEvent, names: Names, seat: (i: unknown) => string): string {
  const a = e.args
  const you = (n: string, verb: string, verbYou: string) => `${n} ${n === "You" ? verbYou : verb}`
  switch (e.name) {
    case "PlayerJoined": return `${you(names(a.player as string), "sits", "sit")} down.`
    case "PlayerLeft": return `${you(names(a.player as string), "leaves", "leave")}.`
    case "PaymentChecked": return a.allPaid ? "Every buy-in arrived." : "A buy-in was missing. Refunded."
    case "RoundStarted": return `Round ${a.round}. Fresh dice.`
    case "BidPlaced": return `${seat(a.seat)}: ${a.quantity} × ${a.face}`
    case "ChallengeMade": return `${you(seat(a.challenger), "calls", "call")} liar.`
    case "ChallengeResolved": return `${a.bidStands ? "Bid stood" : "It was a lie"}. ${you(seat(a.loser), "loses", "lose")} a die.`
    case "TurnTimedOut": return `${you(seat(a.seat), "runs", "run")} out of time.`
    case "PlayerEliminated": return `${you(names(a.player as string), "is", "are")} out.`
    case "GameFinished": return `${you(names(a.winner as string), "wins", "win")}!`
    case "TableCancelled": return "Table cancelled. Refunded."
    default: return ""
  }
}

function PrivacyPanel({ id, t, me, names }: { id: bigint; t: TableData; me?: Address; names: Names }) {
  const active = t.players.filter((_, i) => Number(t.dice[i]) > 0)
  const reads = useReadContracts({
    contracts: active.map((pl) => ({ address: GAME, abi: diceTableAbi, functionName: "diceOf" as const, args: [id, pl] as const })),
    query: { refetchInterval: 6000, enabled: active.length > 0 },
  })
  const hands = active.map((pl, i) => ({ player: pl, handles: (reads.data?.[i]?.result ?? []) as readonly Hex[] })).filter((h) => h.handles.length > 0)
  return <PrivacyXray hands={hands} me={me} names={names} />
}
