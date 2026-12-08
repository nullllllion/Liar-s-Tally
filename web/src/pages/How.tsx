import { go } from "../lib/router.ts"

const STEPS: [string, string][] = [
  ["Sit down", "Free tables need only test ETH. Staked buy-ins are encrypted in your browser."],
  ["Roll", "Everyone's dice are rolled onchain, encrypted. You alone can read yours."],
  ["Bid", "Raise the count, or keep it and raise the face. Ones are wild."],
  ["Call liar", "The contract counts every die while they stay encrypted."],
  ["Settle", "Only the verdict is decrypted, with a proof. The loser drops a die."],
]

export function How() {
  return (
    <div className="mx-auto max-w-[65ch] px-4 py-10">
      <h1 className="text-center font-display text-4xl font-semibold">Rules</h1>
      <p className="mt-2 text-center text-muted">Last player with dice wins the pot.</p>

      <ol className="mt-8 space-y-3">
        {STEPS.map(([title, body], i) => (
          <li key={title} className="card flex items-start gap-4 p-4">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent font-display text-lg font-semibold text-accent-ink">{i + 1}</span>
            <div>
              <h2 className="font-display text-xl font-semibold">{title}</h2>
              <p className="text-muted">{body}</p>
            </div>
          </li>
        ))}
      </ol>

      <h2 className="mt-12 text-center font-display text-2xl font-semibold">Why it needs encryption</h2>
      <div className="card mt-4 overflow-x-auto p-4">
        <table className="w-full min-w-[460px] text-left text-sm">
          <thead className="text-muted">
            <tr>
              <th className="py-2"></th>
              <th>Pub table</th>
              <th>Public chain</th>
              <th className="text-accent">Liar's Tally</th>
            </tr>
          </thead>
          <tbody className="[&_td]:py-2 [&_tr]:border-t [&_tr]:border-line">
            <tr><td className="font-bold">Who sees your dice</td><td>You</td><td>Everyone</td><td>You</td></tr>
            <tr><td className="font-bold">A challenge reveals</td><td>Every hand</td><td>Everything</td><td>One verdict</td></tr>
            <tr><td className="font-bold">Your bluffs</td><td>Remembered</td><td>Public forever</td><td>Never shown</td></tr>
            <tr><td className="font-bold">Who settles it</td><td>The players</td><td>A dealer, or every player online</td><td>The contract alone</td></tr>
          </tbody>
        </table>
      </div>

      <h2 className="mt-12 text-center font-display text-2xl font-semibold">What leaks, honestly</h2>
      <ul className="card mt-4 list-disc space-y-2 p-5 pl-9 text-muted">
        <li>Each challenge reveals one bit: did the bid stand. At two players, that bounds your opponent's count for that face.</li>
        <li>Bids, turns, dice counts and the winner are public, as at a real table.</li>
        <li>Transfers show who paid and who won. Amounts stay encrypted.</li>
        <li>Trust: dice stay private unless 5 of 13 KMS nodes collude. A false verdict needs 7 of 13. The game contract has no owner.</li>
      </ul>

      <div className="mt-10 text-center">
        <button className="btn btn-primary btn-lg" onClick={() => go("lobby")}>Play</button>
      </div>
    </div>
  )
}
