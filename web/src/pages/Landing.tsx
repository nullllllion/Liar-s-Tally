import type { ReactNode } from "react"
import { Die } from "../components/Dice.tsx"
import { EyeOffIcon, LockIcon, ShieldCheckIcon } from "../components/Icons.tsx"
import { go } from "../lib/router.ts"

export function Landing() {
  return (
    <div className="mx-auto flex max-w-3xl flex-col items-center px-4 pt-14 text-center sm:pt-20">
      <h1 className="font-display text-6xl font-semibold tracking-tight">Lift no cups.</h1>
      <p className="mt-4 max-w-md text-xl text-muted">Liar's Dice where nobody sees your dice. Not even the house.</p>
      <button className="btn btn-primary btn-lg mt-8" onClick={() => go("lobby")}>Play</button>
      <button className="mt-4 font-bold text-muted hover:text-ink" onClick={() => go("how")}>How it works</button>

      <div className="felt mt-12 w-full max-w-md rounded-3xl px-6 py-7">
        <div className="flex justify-center gap-2.5">
          {[3, 1, 5, 5, 2].map((f, i) => <Die key={i} face={f} size={48} wild={f === 1} />)}
        </div>
        <p className="mt-5 font-display text-2xl font-semibold text-ok">Bid stood</p>
        <p className="text-sm text-white/70">No cup was lifted</p>
      </div>

      <ul className="mt-10 grid w-full gap-3 sm:grid-cols-3">
        <Feature icon={<LockIcon />}>Your dice, secret</Feature>
        <Feature icon={<EyeOffIcon />}>Only the verdict</Feature>
        <Feature icon={<ShieldCheckIcon />}>Provably fair</Feature>
      </ul>
    </div>
  )
}

function Feature({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="card flex flex-col items-center gap-2 px-4 py-5 text-accent">
      {icon}
      <span className="font-display text-xl font-semibold text-ink">{children}</span>
    </li>
  )
}
