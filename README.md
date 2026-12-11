# Liar's Tally

**Liar's Dice where nobody can see your dice: not the other players, not the house bots, not this website.** When someone calls "liar", every hand is counted under fully homomorphic encryption onchain and only the verdict comes out, signed by a threshold KMS and checked by the contract.

Built on the Zama Protocol (FHEVM) for the Zama Developer Program Mainnet Season 5 (confidential gaming). Runs on Sepolia.

> **This project is not audited, endorsed or operated by Zama. Use at your own risk.**

- Live demo: _added after the Sepolia deploy_
- Contracts: [contracts/](contracts/), main game [DiceTable.sol](contracts/contracts/DiceTable.sol)
- Frontend and bots: [web/](web/)

## Why this game needs FHE

|  | Pub table | Public blockchain | Liar's Tally |
|---|---|---|---|
| Who sees your dice during play | You | Everyone, from the first block | You |
| What a challenge reveals | Every hand at the table | Everything | One verdict |
| Your bluffing history | Remembered by the table | Public forever | Never revealed |
| Who settles a challenge | The players, honestly | A trusted dealer, or every player online to prove their part | The contract, with nobody's cooperation |

Commit-reveal cannot do this: counting dice requires opening every cup. A zero-knowledge version needs every player to produce a proof, so the loser can stall by refusing. Here the contract computes the count over everyone's encrypted dice itself, and the threshold KMS decrypts a single bit.

## How to play

- 2 to 6 players, each starting with 1 to 5 dice (table setting). Every round all dice are re-rolled and each player sees only their own.
- On your turn, either **bid** (`quantity × face`, "there are at least N dice showing F on the table") or call **liar** on the previous bid.
- A raise is a higher quantity with any face, or the same quantity with a higher face.
- **Ones are wild** by default: they count as any face, and nobody may bid on ones.
- After a challenge, the matching dice across all hands are counted under encryption.
  - If the count is at least the bid, the challenger loses a die.
  - Otherwise the bidder loses a die.
- A player with no dice is out. The last player with dice wins the pot.
- If the player to move lets their clock run out, anyone can eliminate them. Then a new round is rolled.
- **Free tables** need only test ETH for gas. **Staked tables** take a buy-in in cUSDT, Zama's confidential USDT (ERC-7984).

## The table

Games are played in a 3D game room rendered with WebGL (three.js through react-three-fiber).

- **The room:** you sit at a lamp-lit felt table with leather dice cups. Opponents are seated characters generated from their wallet address. House bots are robots.
- **Expressions follow the game:** players think on their turn, flinch when called a liar, smile or slump at the verdict, and celebrate a win.
- **Peeking:** click your cup, or the "Peek at your dice" button, to lift it and see your decrypted dice. Nobody else's cup ever lifts.
- **During a challenge:** every cup rattles and a blue ring pulses while the count runs under encryption. The ring turns green or red for the verdict.
- **Fast on modest hardware:**
  - all textures are painted in code (no image or HDR downloads)
  - geometry and materials are shared
  - each die is one draw call from a texture atlas
  - one shadow-casting light
  - labels are plain DOM nodes positioned by a single projector
  - resolution and shadows drop automatically if the frame rate falls

  A full 4-player room is about 110 draw calls and 40k triangles.
- **Loading and fallback:** the 3D code is a separate chunk (about 275 KB gzipped) loaded only on a table page. There is a flat 2D view for devices without WebGL, or by choice.
- **Accessibility:** all controls (bids, challenges, peeking) are regular buttons, so keyboard and screen-reader play still works. Reduced-motion settings calm the animations.

## What stays encrypted, and who can read it

| Value | Type | Who can decrypt | When it becomes public |
|---|---|---|---|
| Each die | `euint8` | Its owner only. The game contract can compute on it but has no function that reveals it. | Never |
| Challenge result | `ebool` (or `euint8` in "exact count" mode) | Everyone, once published | At settlement, with a KMS proof |
| Buy-in amount | `euint64` (cUSDT) | Payer, game, token | Never in plaintext onchain |
| Paid flag per seat | `ebool` | Game only | Never individually. Only the AND across all seats is decrypted. |
| Pot | `euint64` | Game, then winner | Never in plaintext |
| Chip balances | `euint64` (cUSDT) | Holder | Never |
| Bids, turns, dice counts, eliminations, winner | plaintext | Everyone | Live, as at a real table |

The app shows this live in the **Privacy X-ray** panel. It reads `ACL.isAllowed` for every die in play against every player. A **Try to peek** button tries to decrypt an opponent's die with your own wallet, and you can watch the relayer refuse.

## How it works

```mermaid
sequenceDiagram
    participant P as Player (browser)
    participant G as DiceTable (Sepolia)
    participant Z as Zama coprocessors + KMS
    participant K as Keeper / anyone
    G->>Z: round start: FHE.randEuint32 per die, grant each die to its owner only
    P->>Z: user decryption of own dice (EIP-712 permit, re-encrypted for this browser)
    P->>G: bid(quantity, face)  (plaintext tx, no FHE)
    P->>G: challenge()
    G->>Z: isIn / eq per die, FHE.sum, FHE.ge -> verdict, makePubliclyDecryptable(verdict)
    K->>Z: public decryption of the verdict
    Z-->>K: verdict + threshold KMS signatures
    K->>G: resolve(verdict, proof)  -> FHE.checkSignatures, loser drops a die, new round rolled
```

- **Roll.** `FHE.randEuint32(2^30)`, then multiply by 3 and shift right by 29, gives a face. The roll happens inside the transaction that locks the round, and each die gets `FHE.allowThis` plus `FHE.allow(owner)`. Nothing else.
- **Count.** Every die in play gets the same operations: with wild ones, `FHE.isIn` checks the die against the encrypted values for "one" and for the bid face. Without wild ones it is `FHE.eq`. The results are added with `FHE.sum` (new in FHEVM v0.13). Verdict mode adds one `FHE.ge`. Only the result handle is made publicly decryptable.
- **Settle.** `resolve` rebuilds the handle from storage, calls `FHE.checkSignatures`, and then flips state. Anyone can call it. Replays fail because the table has already left the `Revealing` phase.
- **Money.**
  - Humans join staked tables with `cUSDT.confidentialTransferAndCall(game, encryptedBuyIn, proof, tableId)`. The amount is encrypted in the browser.
  - Bots use an operator approval and `joinWithOperator`, so they never need to encrypt.
  - The pot leaves as one encrypted `confidentialTransfer` to the winner.
- **Bots and keeper** ([web/server/bot.ts](web/server/bot.ts)):
  - Bots are ordinary players with their own keys. They decrypt only their own dice, through the same user-decryption path as a human.
  - The keeper posts public decryptions with their proofs. It is a convenience: every player can post the proof from the UI.

## Fairness and verification

- **Unpredictable dice.** The FHE random seed is public (the protocol emits it in `FheRand`), but the value depends on a key that the KMS holds in shares. Nobody can predict a die.
- **No grinding.** Every die is rolled for everyone at once, after seats and stakes are locked, and never re-rolled on request. A player who stalls after seeing their dice is eliminated and forfeits. That blocks the decrypt-then-abort attack.
- **Unbiased faces.** The 30-bit mapping splits 2^30 values across six faces with counts that differ by at most one, so every face has probability 1/6 to within about 1.2e-9. The cheaper 8-bit version used by earlier projects is off by 0.5%.
- **Every verdict carries a proof.** The contract only accepts a decryption with valid KMS signatures.
- **Re-verify from your own browser.** The **Verify** page:
  - re-fetches every revealed value
  - re-checks its signatures against the onchain KMSVerifier (`eth_call`, no gas)
  - compares the value with what the contract acted on
  - confirms that no die handle from any round was ever made public
- **What you trust.**
  - Dice privacy holds unless 5 or more of the 13 KMS nodes collude.
  - A false verdict would need 7 of 13 signers to lie.
  - Honest dice need fewer than 3 of 5 coprocessors cheating, and cheating would be detectable by recomputation.
  - Protocol governance holds upgrade keys.
  - The game contract has no owner and no admin functions.

## What leaks (residual, by design)

- **One bit per challenge.** Each challenge reveals whether the bid stood. At a 2-player table that bounds your opponent's count for that face. That is the game itself, and far less than opening every cup.
- **Exact-count mode leaks more.** It is optional and off by default. At a 2-player table, count minus your own dice equals the opponent's count for that face.
- **Op shape is public, but carries no secret.** The coprocessor emits one event per FHE operation. Our sequence depends only on public inputs (dice in play, face, wild setting). A test asserts that the op trace is identical across different hidden outcomes.
- **Transfers show addresses.** Transfer events show who paid and who won. Amounts stay encrypted. A failed buy-in shows as a transfer plus refund pair.
- **Timing.** How long a player hesitates is visible, as at a real table.
- **Token observers.** The cUSDT wrapper's owner can add observers who see amounts. That is the token's policy, and it does not affect dice.

## Measurements

HCU (homomorphic compute units) and gas per transaction, from the mock test suite with `@fhevm/solidity` 0.13.4. Sepolia's limits are 20,000,000 HCU and 5,000,000 sequential depth per transaction. The worst case here is about half of that.

| Action | Global HCU | Max depth | Gas |
|---|---|---|---|
| Bid | 0 | 0 | 42,033 |
| Start, 2 players × 2 dice | 1,284,128 | 321,032 | 1,485,710 |
| Challenge, 2 × 2, verdict, wild ones | 428,292 | 214,264 | 868,694 |
| Resolve + re-roll 3 dice | 963,096 | 321,032 | 1,231,602 |
| Staked join (`confidentialTransferAndCall`) | 1,689,192 | 738,000 | 2,134,458 |
| Bot join through operator, fills table | 856,064 | 369,032 | 1,220,215 |
| Payment check passed + roll 2 × 1 | 642,064 | 321,032 | 1,011,544 |
| Payment check failed + 3 refunds | 1,758,096 | 803,000 | 2,028,088 |
| Start, 6 × 5 (worst case) | 9,630,960 | 321,032 | 9,958,339 |
| Challenge, 6 × 5 | 2,319,024 | 250,364 | 4,147,756 |
| Resolve + re-roll 29 dice | 9,309,928 | 321,032 | 9,245,519 |

Latency measured on Sepolia with SDK 3.7.1, 2026-11-09:

| Operation | Typical |
|---|---|
| Public decryption with proof (handle already computed) | 2.6 s Node, 3.3 s browser |
| Encrypt the buy-in in the browser | 8.6 s, or 4.1 s with cross-origin isolation |
| Block time | about 12 s |

A Quick game against a bot (2 dice each) takes about 3 to 5 minutes on Sepolia. Locally it takes under 20 seconds.

## Repository layout

```
contracts/   Hardhat project: DiceTable.sol, ChipFaucet.sol, mocks, tests, deploy script
web/         Vite + React app, Zama React SDK, wagmi/viem
  src/       pages (landing, lobby, table, verify), components, game rules and bot strategy
  src/three/ the 3D game room: scene, characters, dice and cups, procedural textures
  DESIGN-SYSTEM.md  type, colour, components and copy rules
  server/    house bots and keeper (used by Vercel functions and the local keeper)
  api/       Vercel functions: /api/tick, /api/seat-bots
  scripts/   local keeper, end-to-end game script, UI smoke test, 3D screenshots, table history printer
```

## Run it locally

Requirements: Node 22+ and pnpm. Installs respect a 7-day minimum release age, so versions are pinned.

```sh
# 1. contracts: install, test, start a local FHEVM chain, deploy
cd contracts
pnpm install
pnpm test                      # 57 tests
pnpm chain                     # terminal 1: hardhat node with the FHEVM cleartext stack
pnpm deploy:localhost          # writes web/src/config/deployments.json

# 2. web: keeper + bots, then the app
cd ../web
pnpm install
pnpm keeper:local              # terminal 2: bots and keeper on :8787 (public hardhat keys)
VITE_CHAIN_ID=31337 pnpm dev   # terminal 3: http://localhost:5173, use "Dev wallet"

# 3. optional checks
pnpm test                                   # bot strategy and rules
node scripts/e2e-vs-bot.ts                  # scripted staked game vs a bot, proofs checked
node scripts/ui-smoke.ts                    # headless browser plays free and staked games on the 3D table
node scripts/scene-shots.ts                 # screenshots of the 3D room at key moments
```

## Deploy to Sepolia

```sh
cd contracts
DEPLOYER_PRIVATE_KEY=0x... pnpm deploy:sepolia   # reuses the official cUSDTMock, writes deployments.json
pnpm export:abi
```

Vercel project rooted at `web/`, with these environment variables (see [web/.env.example](web/.env.example)):

| Variable | Purpose |
|---|---|
| `VITE_CHAIN_ID=11155111` | Chain id for the frontend |
| `VITE_RPC_URL` | A dedicated RPC (the public one drops calls under load) |
| `VITE_BOT_ADDRESSES` | Bot addresses, so the UI can name them |
| `CHAIN_ID`, `RPC_URL` | The same settings for the server-side functions |
| `BOT_KEYS` | Comma-separated private keys of funded bot accounts, server-side only |

Then run the end-to-end check against the live deployment:

```sh
CHAIN_ID=11155111 HUMAN_KEY=0x... API=https://<app>/api node web/scripts/e2e-vs-bot.ts
```

## Tests

- **Contracts:** 57 Hardhat tests in mock mode ([contracts/test/](contracts/test/)).
  - **Coverage of `DiceTable`:** 99.6% of lines, 100% of functions, 97.9% of branches. The one uncovered line is an unreachable fallback `return`.
  - **Coverage of `ChipFaucet`:** 100%.
  - **Lint:** solhint is clean.
  - **Rules:** config validation, seating, every raise rule, turn order, settlement in all four mode combinations, timeouts and skipped seats.
  - **Privacy:**
    - an ACL matrix for every die against every player and an outsider
    - exactly one public handle per challenge
    - the verdict is a boolean
    - the op trace does not depend on hidden dice
    - replayed, wrong or foreign proofs are rejected
  - **Money:**
    - faucet
    - exact, under, over and zero-balance buy-ins
    - the operator path
    - refunds
    - payout amounts checked by decrypting as the holder
    - abandon
    - token-only callback
    - pot ACL
  - **Simulation:** 8 seeded random full games plus a staked one. After every challenge, the revealed verdict must match the true dice. HCU guard tests run on the worst-case table.
- **Web:** strategy and rules unit tests (`node --test`), type-check, and production build.
- **End to end:** `scripts/e2e-vs-bot.ts` (scripted staked game against a bot, every proof checked onchain) and `scripts/ui-smoke.ts`. The smoke test plays free and staked games in headless Chromium, checks the verify page and the peek refusal, checks that the balance moves by exactly the buy-in, and checks the phone layout.

## What is not done

- **Sepolia deployment.** The phase-1 latency measurements already ran against the live relayer and KMS. The deploy itself waits on test ETH for the deployer.
- **Post-game audit mode (P1).** A table option to publish every die after the game, so anyone can recompute every verdict from scratch. Today a player verifies verdicts through KMS signatures, not by recounting.
- **Session keys (P1).** Every bid needs a wallet confirmation.
- **"Spot on" calls (P1).**
- **Leaderboards (P1).**
- **Turn timeouts are manual.** Someone has to call `claimTimeout`. The keeper does not eliminate humans automatically.
- **Infrastructure dependency.** If the relayer or KMS stalls, a table waits. After an hour anyone can abandon it, and everyone is refunded.
- **Not audited.** The OpenZeppelin confidential contracts it builds on are themselves marked experimental.

## Credits

Built with the Zama Protocol (FHEVM, the Zama SDK, the Hardhat plugin) and OpenZeppelin Confidential Contracts (ERC-7984). Liar's Dice is a traditional public-domain game.

License: MIT.
