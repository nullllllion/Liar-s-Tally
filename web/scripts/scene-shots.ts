// Visual check of the 3D table: opens a 4-player table against bots and screenshots the room at key moments.
// Needs the local stack (see README). Software WebGL (SwiftShader) is slow but renders the same picture.
//   node scripts/scene-shots.ts [baseUrl] [width] [height]
import { chromium } from "playwright-core"
import { homedir } from "node:os"
import { mkdirSync } from "node:fs"

const BASE = process.argv[2] ?? "http://localhost:5173"
const W = Number(process.argv[3] ?? 1280)
const H = Number(process.argv[4] ?? 900)
mkdirSync("screenshots", { recursive: true })

const browser = await chromium.launch({
  executablePath: `${homedir()}/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome`,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
})
const page = await browser.newPage({ viewport: { width: W, height: H } })
const errors: string[] = []
page.on("pageerror", (e) => errors.push(String(e)))
page.on("console", (m) => m.type() === "error" && errors.push(m.text()))
const shot = (name: string) => page.screenshot({ path: `screenshots/scene-${W}-${name}.png` })
const stats = () => page.evaluate(() => (window as unknown as { __three?: { calls: number; triangles: number } }).__three)

try {
  await page.goto(`${BASE}/#/lobby`)
  await page.getByRole("button", { name: "Dev wallet" }).click()
  const sign = page.getByRole("button", { name: "Sign permit" })
  await sign.waitFor({ timeout: 8000 }).then(() => sign.click()).catch(() => undefined)
  await page.waitForFunction(() => !document.body.textContent?.includes("Sign permit"), null, { timeout: 30000 })

  await page.getByText("More options").click()
  await page.getByRole("button", { name: "4 players vs 3 bots" }).click()
  await page.waitForURL(/#\/table\/\d+/, { timeout: 90000 })
  await page.locator("canvas").waitFor({ timeout: 60000 })
  await page.waitForTimeout(6000)
  await shot("1-seated")
  console.log("stats", JSON.stringify(await stats()))

  // Peek with the on-screen button (clicking the cup itself does the same).
  await page.getByRole("button", { name: "Peek", exact: true }).click()
  await page.waitForTimeout(2500)
  await shot("2-peek")

  // Bid, let the bots play, and call liar on our next turn if nobody has yet. Then catch the reveal.
  await page.getByRole("button", { name: /^Bid \d+ × \d$/ }).click()
  await page.waitForTimeout(1500)
  await shot("2b-bid")
  await page.getByRole("button", { name: "Hide", exact: true }).click().catch(() => undefined)
  await page
    .waitForFunction(() => document.body.textContent?.includes("Liar!") || !!document.querySelector("button[class*='btn-danger']"), null, { timeout: 120000 })
    .catch(() => undefined)
  const liar = page.getByRole("button", { name: "Call liar" })
  if (await liar.isVisible().catch(() => false)) await liar.click()
  await page.waitForFunction(() => document.body.textContent?.includes("Liar!"), null, { timeout: 60000 }).catch(() => undefined)
  await page.waitForTimeout(400)
  await shot("3-reveal")
  await page.waitForFunction(() => /Bid stood|It was a lie|wins!|win!/.test(document.body.textContent ?? ""), null, { timeout: 120000 }).catch(() => undefined)
  await page.waitForTimeout(1500)
  await shot("4-verdict")
  console.log("stats", JSON.stringify(await stats()))
  console.log("errors", errors.length, errors.slice(0, 5).join("\n"))
} catch (e) {
  console.error("SCENE SHOTS FAILED", e)
  errors.slice(0, 8).forEach((x) => console.log("  ", x.slice(0, 400)))
  await shot("error")
}
await browser.close()
