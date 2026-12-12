# Submission kit

Everything you need to record, post and submit. The video and the X post must come from you: the rules exclude AI-generated video or voice.

## Before you submit

- [ ] **Final name.** It must not contain "Zama". Working title: Liar's Tally. Alternatives: Cupfall, Hushcount, Under the Cup, Bluffwell. Check that the X handle and domain are free before you commit.
- [ ] **Relayer API key.** Request it with the **same email** you will submit with. The form checks this. The SDK docs link the request form: https://forms.gle/jq84zEek1oiv3kBz9
- [ ] **Sepolia deploy.**
  - Fund the deployer, then run `cd contracts && DEPLOYER_PRIVATE_KEY=0x... pnpm deploy:sepolia`.
  - Verify the contracts on Etherscan.
  - Fund three bot accounts with a little Sepolia ETH.
- [ ] **Vercel deploy of `web/`** with the variables in `web/.env.example`. Use a dedicated RPC.
- [ ] **Live check.**
  - Run `CHAIN_ID=11155111 HUMAN_KEY=0x... API=https://<app>/api node web/scripts/e2e-vs-bot.ts`.
  - Keep the generated report.
- [ ] **README links.** Fill in the demo URL and the contract addresses.
- [ ] **Stranger test.** Someone who has never seen the app goes from the landing page to a finished staked game in under 8 minutes, without help.
- [ ] **Disclaimer.** Visible in the app footer and the README (already there).
- [ ] **Video** recorded, then uploaded (YouTube unlisted or Loom).
- [ ] **X thread** posted.
- [ ] **Submit once** at https://forms.zama.org/zama-developer-program-mainnet-season-5-confidential-gaming. Target Dec 12. The deadline is Dec 14, 23:59 AoE. One submission per email, and it cannot be edited.

## 3-minute video script

Modeled on the videos of past Zama winners (Cipher21, SaveTogether, CachePot, Circux and others). Simple words, short sentences.

What the winners did, so copy it:
- **Face on camera.** 6 of the 7 winners kept a small webcam bubble in a corner. The form asks for a "real-person pitch".
- **Mostly live demo.** Most of each video was the real Sepolia app, with real wallet pop-ups. Few slides, little code.
- **Fast start.** Name, a one-line pitch and the problem, all in the first 15 seconds.
- **One "hidden, then shown only to me" moment.** Cipher21's own cards, Circux's masked balance.
- **A screen that proves it's fair.** SaveTogether's Verify tab, CachePot's draw history.
- **One design choice in plain words, plus one honest tradeoff.** This is what made SaveTogether stand out.
- **Light polish.** Zoom in on the key moments, and add captions. Circux burned them in.
- **Under 3:00.** Some winners ran long, but the Season 5 form says "Maximum 3 minutes". SaveTogether hit exactly 3:00.

How to record:
- Use Loom or a similar tool: full browser plus a webcam bubble in the bottom-left corner, in one take.
- Play Quick Play against the bot for 10 cUSDT. It's 2 dice each, so a full game is short.
- Record the Privacy tab during a round, while the dice are still live.
- Cut the block waits in the edit and write "sped up" on screen.
- Add captions. Do 2 or 3 takes. A few "uh"s are fine, every winner had them.
- Post the video natively in X post 1. The form prefers X, and that one link can fill both the video and the X post fields.

### Scene 1 (0:00–0:15) Hello
On screen: your face big, then the landing page "Lift no cups."

> Hi, I'm [your name]. This is Liar's Tally, the game I built for the Zama Developer Program. It's Liar's Dice where nobody can see your dice. Not the other players. Not the bots. Not even me, the developer.

### Scene 2 (0:15–0:35) The problem
On screen: Rules, then zoom on the "Why it needs encryption" table.

> In Liar's Dice, everyone hides their dice under a cup. You bid, or you call liar. But every time someone calls liar, everyone lifts their cup. Now the whole table knows your hand. On a blockchain it's worse. Your dice are public from the start.

### Scene 3 (0:35–0:55) Sit down
On screen: Play, pick 10 cUSDT, "Play vs bot", "Encrypting your buy-in…", the wallet pop-up.

> Let's play a bot for 10 confidential USDT. My buy-in is encrypted in my browser before it's sent. The table only learns one thing: did everyone pay? Yes or no.

### Scene 4 (0:55–1:20) My dice
On screen: the 3D table. "See your dice", sign, then "Peek". Zoom on your dice, then on the bot's closed cup. Place your bid.

> These are my dice. They were rolled onchain, and they're encrypted. Only I can unlock them. The bot is a player like me. It sees its own dice, not mine. I'll bid two fours.

### Scene 5 (1:20–1:50) Liar!
On screen: the bot calls liar. The cups shake, the blue ring pulses, then the verdict.

> The bot calls liar. Now the contract counts the dice in both hands. It does this while they're still encrypted. Then it shows just one answer: was the bid true?

If you see "Bid stood":
> Yes. The bot loses a die.

If you see "It was a lie":
> No. I lose a die.

Then:
> That's the key idea. We never unlock the dice to settle. So no cup is ever lifted.

### Scene 6 (1:50–2:10) Try to cheat
On screen: round 2. The Privacy tab, "Who can read each die", "Try to peek at [bot]'s die", then "Refused, as it should be".

> Can I cheat? This panel shows who can read each die. It comes straight from the chain. Each die has one reader: its owner. Let me try to read the bot's die with my wallet. Refused. Good.

### Scene 7 (2:10–2:25) Finish the game
On screen: the last challenge, then "You win!" or the bot's win. Sped up.

> Lose all your dice and you're out. The last player with dice wins the pot.

Then say whichever is true:
> And that's me.
> This time, the bot.

### Scene 8 (2:25–2:45) Is it fair?
On screen: the Verify page, "Re-verify all", the green checks.

> Is it fair? The dice are rolled onchain, for everyone at once. Nobody can pick their roll. Every answer comes with a signed proof. You can re-check the whole game right here, in your browser.

### Scene 9 (2:45–3:00) Honest close
On screen: Rules, "What leaks, honestly" for 2 seconds, then your face with the link.

> What's public? Bids, dice counts, and who lost a die. Same as a real table. That's Liar's Tally. The link is below. Come call my bluff.

## X thread (7 posts)

Modeled on the winners' threads:
- **bleu (Season 3):** opens with the problem in one line, has an honest-limits post, and puts the links last with emoji labels.
- **Paayee (Season 3):** short, punchy lines.

Season 5 rivals already use "a public chain breaks the game" and "poker on a glass table". So lead with what only this game has: no cup is ever lifted.

The form needs @zama and #ZamaDeveloperProgram, so both are in post 1, the link you submit. Every post is under 280 characters.

**1/** (attach the pitch video)
> Liar's Tally: Liar's Dice where nobody can see your dice. Not the other players, not the bots, not even me.
>
> When someone calls liar, no cup is ever lifted. 🎲
>
> Built on @zama. Live on Sepolia. #ZamaDeveloperProgram 🧵

**2/**
> In a real game, every "liar!" makes the whole table lift their cups. Now everyone knows your hand, and how you bluff.
>
> On a normal blockchain it's worse. Your dice are public from the first roll.

**3/** (attach a GIF of the challenge)
> Here, every die is encrypted onchain. Only its owner can read it.
>
> When someone calls liar, the contract counts the dice while they stay encrypted. Then it reveals one answer: was the bid true? Yes or no. Nothing else.

**4/**
> Fair by design:
> 🎲 Dice are rolled onchain, for everyone at once
> ✍️ Every answer comes with a signed proof the contract checks
> 🔍 A Verify page re-checks every game from your browser

**5/** (attach a screenshot of the refused peek)
> Try to cheat. Open the Privacy tab and try to read the bot's die with your own wallet. It's refused.
>
> Buy-ins are confidential USDT. The table only learns one thing: did everyone pay?

**6/**
> What stays public: bids, dice counts, and who lost a die. Same as a real table.
>
> Testnet only. Not audited. Use at your own risk.

**7/**
> Play against the house bots, free or for test cUSDT:
> 🎮 Play: [demo link]
> 📜 Code: [repo link]
>
> Built for the @zama Developer Program, Season 5.
