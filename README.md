# Liar's Tally

Liar's Dice where nobody can see your dice. Not the other players, not the bots, not even this website. You play at a 3D table in your browser.

**Play it here: [liar-s-tally.vercel.app](https://liar-s-tally.vercel.app/)** (Sepolia testnet)

> This project is not audited, endorsed or operated by Zama. Use at your own risk.

## Why it needs encryption

At a real table you hide your dice under a cup. On a normal blockchain everyone can see everything. Here every die stays encrypted onchain. When someone calls liar, the contract counts the dice while they are still encrypted, and only the answer comes out. Nobody has to open their cup.

## How to play

* 2 to 6 players. Each starts with 1 to 5 dice.
* At the start of each round all dice are rolled. You only see your own.
* On your turn, bid or call liar. A bid of "3 fives" means there are at least three fives on the table.
* Each bid must go up: more dice, or the same number with a higher face.
* Ones are wild by default. They count as any face.
* When someone calls liar, the dice are counted. If the bid was right, the caller loses a die. If not, the bidder loses one.
* Lose all your dice and you are out. The last player left wins.
* If a player runs out of time, anyone can remove them.
* Free tables only cost test ETH for gas. Staked tables use cUSDT, a confidential ERC7984 token, and the winner takes the pot.

## What stays secret

* Your dice. Only you can read them, and they are never revealed.
* Every hand during a challenge. Only the result is made public.
* Buy ins, the pot and balances. They stay encrypted the whole time.

Bids, turns and how many dice each player has are public, like at a real table.

## How it works

* The contract rolls each die with onchain FHE randomness and lets only its owner decrypt it.
* A challenge counts the matching dice across all hands under encryption. Only the yes or no answer can be decrypted.
* Zama's key holders decrypt that answer and sign it. The contract checks the signatures before it acts. Anyone can submit the answer.
* House bots are normal players with their own keys. They can only read their own dice.
* If an answer never arrives, anyone can cancel the table after one hour. Everyone gets their buy in back.

## What leaks

Each challenge tells everyone whether the bid was right. With two players, that hints at the other hand. That is the game itself, and far less than opening every cup. Transfers show who paid and who won, but not how much.

## Check it yourself

The Verify page fetches every revealed result again and checks its signatures against the chain. It also confirms that no die was ever made public. At the table you can try to peek at an opponent's die and watch the request get refused.

## Contracts on Sepolia

* DiceTable: [0x64e628b91ebDCDa387e2c0D9B5eDEa7A9B5384b4](https://sepolia.etherscan.io/address/0x64e628b91ebDCDa387e2c0D9B5eDEa7A9B5384b4#code)
* ChipFaucet: [0x0f2f343B487aCD6e91CaE088457EdcB2548eA997](https://sepolia.etherscan.io/address/0x0f2f343B487aCD6e91CaE088457EdcB2548eA997#code)
* cUSDT: [0x4E7B06D78965594eB5EF5414c357ca21E1554491](https://sepolia.etherscan.io/address/0x4E7B06D78965594eB5EF5414c357ca21E1554491)

## Run it locally

You need Node 22 and pnpm.

```sh
# terminal 1: local chain
cd contracts && pnpm install && pnpm chain

# terminal 2: deploy, then start the bots
cd contracts && pnpm deploy:localhost
cd ../web && pnpm install && pnpm keeper:local

# terminal 3: the app
cd web && VITE_CHAIN_ID=31337 pnpm dev
```

Open http://localhost:5173 and pick "Dev wallet".

## Deploy to Sepolia

```sh
cd contracts
DEPLOYER_PRIVATE_KEY=0x... pnpm deploy:sepolia
npx hardhat vars set ETHERSCAN_API_KEY
pnpm verify:sepolia
pnpm export:abi
```

Then deploy the `web` folder on Vercel with the settings in `web/.env.example`.

## Tests

The contract tests cover the rules, privacy, payments and seeded random games. After every simulated challenge they check that the revealed result matches the real dice. Run `pnpm test` in `contracts` and in `web`.

## Built with

The Zama Protocol, the Zama SDK and OpenZeppelin Confidential Contracts. Liar's Dice is a traditional game.

License: MIT
