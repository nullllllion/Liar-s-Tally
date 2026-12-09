// UI smoke test: plays full games against a house bot through the real interface in headless Chromium.
// Needs the local stack: hardhat node + deploy, `pnpm keeper:local`, and `VITE_CHAIN_ID=31337 pnpm dev`.
//   node scripts/ui-smoke.ts [baseUrl]
import { chromium, type Page } from "playwright-core"
import { homedir } from "node:os"
import { mkdirSync } from "node:fs"

const BASE = process.argv[2] ?? "http://localhost:5173"
const OUT = "screenshots"
mkdirSync(OUT, { recursive: true })

// Software WebGL so the 3D table is exercised, not the flat fallback.
const browser = await chromium.launch({
  executablePath: `${homedir()}/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome`,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
})
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const errors: string[] = []
page.on("pageerror", (e) => errors.push(String(e)))
page.on("console", (m) => m.type() === "error" && errors.push(m.text()))
const t0 = Date.now()
const log = (m: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`)
const shot = (name: string, p: Page = page) => p.screenshot({ path: `${OUT}/${name}.png`, fullPage: true })
// textContent, not innerText: innerText applies CSS text-transform ("WINNER").
const mainText = async () => (await page.locator("main").textContent()) ?? ""

async function balance(): Promise<number | undefined> {
  const text = await page.locator("header").getByText(/cUSDT$/).textContent().catch(() => "")
  if (!text || !/\d/.test(text)) return undefined
  return Number(text.replace(/[^\d.]/g, ""))
}

/** Starts a game from the lobby button `start`, plays it to the end, returns the winner's label. */
async function playGame(stake: "Free" | "10 cUSDT", tag: string) {
  await page.goto(`${BASE}/#/lobby`)
  await page.getByRole("radio", { name: stake }).first().click()
  await page.getByRole("button", { name: "Play vs bot" }).click()
  await page.waitForURL(/#\/table\/\d+/, { timeout: 90000 })
  log(`${tag}: table ${page.url().split("/").pop()} created, bot seated`)
  await page.locator("canvas").waitFor({ timeout: 60000 })

  let shotBid = false
  let shotReveal = false
  let failedTx = 0
  for (let i = 0; i < 400; i++) {
    const text = await mainText()
    if (text.includes("Winner")) break
    if (text.includes("a lie!") && !shotReveal) {
      await shot(`${tag}-revealing`)
      shotReveal = true
    }
    // It is our move exactly when the Bid button exists (it only renders on our turn).
    if (await page.getByRole("button", { name: /^Bid \d+ × \d$/ }).isVisible().catch(() => false)) {
      await page.getByRole("img", { name: /^die showing/ }).first().waitFor({ timeout: 30000 })
      if (!shotBid) {
        await shot(`${tag}-my-turn`)
        shotBid = true
      }
      const liar = page.getByRole("button", { name: "Call liar" })
      const bid = page.getByRole("button", { name: /^Bid \d+ × \d$/ })
      const canChallenge = await liar.isVisible().catch(() => false)
      const canBid = (await bid.isVisible().catch(() => false)) && (await bid.isEnabled())
      if (canChallenge && (!canBid || Math.random() < 0.45)) {
        log(`${tag}: I call liar`)
        await liar.click()
      } else if (canBid) {
        log(`${tag}: I ${await bid.innerText()}`)
        await bid.click()
      }
      if (await page.getByText(/not your turn|reverted|does not beat the current bid\./).count()) failedTx++
      // Wait until the move is reflected on screen before considering the next one.
      await page.getByRole("button", { name: /^Bid \d+ × \d$/ }).waitFor({ state: "hidden", timeout: 30000 }).catch(() => undefined)
      continue
    }
    await page.waitForTimeout(500)
  }
  await page.getByText("Winner").waitFor({ timeout: 60000 })
  const winner = await page.getByTestId("winner").first().textContent()
  log(`${tag}: finished, winner ${winner}, moves rejected by the chain: ${failedTx}`)
  await shot(`${tag}-finished`)
  if (failedTx > 0) throw new Error("the UI offered a move that reverted")
  return winner
}

async function main() {
  await page.goto(`${BASE}/#/`)
  await page.getByRole("heading", { name: "Lift no cups." }).waitFor()
  await shot("01-landing")

  await page.locator("main").getByRole("button", { name: "Play", exact: true }).click()
  await page.getByRole("button", { name: "Dev wallet" }).click()
  const sign = page.getByRole("button", { name: "Sign permit" })
  await sign.waitFor({ timeout: 8000 }).then(() => sign.click()).catch(() => undefined)
  await page.waitForFunction(() => !document.body.textContent?.includes("Sign permit"), null, { timeout: 30000 })
  log("connected and permit signed")
  await shot("02-lobby")

  // 1. Free game, then verify every proof from the browser.
  await playGame("Free", "free")
  await page.locator("main").getByRole("button", { name: "Verify", exact: true }).last().click()
  await page.getByRole("heading", { name: /Verify table/ }).waitFor()
  await page.getByRole("button", { name: /Re-verify all/ }).click()
  await page.waitForFunction(() => !document.body.textContent?.includes("checking…"), null, { timeout: 60000 })
  const verified = await page.getByText("✓ verified").count()
  const failed = await page.getByText("✗ failed").count()
  log(`verify page: ${verified} verified, ${failed} failed`)
  await shot("06-verify")
  if (failed > 0 || verified === 0) throw new Error("verification failed")

  // 2. Staked game: buy-in encrypted in the browser, sent with confidentialTransferAndCall, pot paid to the winner.
  await page.goto(`${BASE}/#/lobby`)
  // The faucet button only appears when the balance cannot cover a buy-in.
  const drip = page.getByRole("button", { name: "Get 100 cUSDT" })
  await drip.waitFor({ timeout: 6000 }).then(() => drip.click()).catch(() => log("staked: balance already covers the buy-in"))
  await page.waitForTimeout(9000) // faucet tx, then the balance chip refreshes
  const before = await balance()
  const winner = await playGame("10 cUSDT", "staked")
  await page.waitForTimeout(9000)
  const after = await balance()
  log(`staked: balance ${before} -> ${after} cUSDT`)
  if (before === undefined || after === undefined || Math.abs(after - before) !== 10) throw new Error("staked payout did not move exactly the buy-in")
  if (after > before !== (winner === "You")) throw new Error("balance moved the wrong way")

  // 3. Privacy X-ray and the live try-to-peek attack, on a fresh table.
  await page.goto(`${BASE}/#/lobby`)
  await page.getByRole("radio", { name: "Free" }).first().click()
  await page.getByRole("button", { name: "Play vs bot" }).click()
  await page.waitForURL(/#\/table\/\d+/, { timeout: 60000 })
  await page.getByRole("button", { name: "Privacy", exact: true }).click()
  await page.getByRole("button", { name: /Try to peek/ }).click()
  await page.getByText("Refused, as it should be").waitFor({ timeout: 30000 })
  log("try-to-peek was refused by the ACL")
  await shot("07-xray")

  // 4. Phone layout on every main screen.
  const tableHash = `#/table/${page.url().split("/").pop()}`
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } })
  for (const path of ["#/", "#/lobby", "#/how", tableHash]) {
    await phone.goto(`${BASE}/${path}`)
    await phone.waitForTimeout(1500)
    const overflow = await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    if (overflow) throw new Error(`horizontal overflow at phone width on ${path}`)
  }
  await shot("08-phone-table", phone)
  log("phone layout: no horizontal overflow on landing, lobby, how, table")
}

try {
  await main()
  const serious = errors.filter((e) => !/favicon|ERR_CONNECTION_REFUSED|Download the React DevTools/i.test(e))
  log(`console errors: ${serious.length}`)
  serious.slice(0, 8).forEach((e) => console.log("  ", e.slice(0, 200)))
  await browser.close()
  process.exit(serious.length > 0 ? 1 : 0)
} catch (e) {
  console.error("UI SMOKE FAILED", e)
  await shot("error").catch(() => undefined)
  errors.slice(0, 10).forEach((x) => console.log("  ", x.slice(0, 200)))
  await browser.close()
  process.exit(1)
}
