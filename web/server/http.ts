// Request handlers shared by the Vercel functions (api/) and the local keeper's HTTP server.
import { envFromProcess, seatBots, tick } from "./bot.ts"

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

async function readId(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { tableId?: string | number; count?: number }
  const id = BigInt(body.tableId ?? -1)
  if (id <= 0n) throw new Error("tableId required")
  return { id, count: Math.max(1, Math.min(5, Number(body.count ?? 1))) }
}

export async function handleTick(req: Request) {
  try {
    const { id } = await readId(req)
    return json({ ok: true, result: await tick(envFromProcess(), id) })
  } catch (e) {
    return json({ ok: false, error: String((e as Error)?.message ?? e).slice(0, 300) }, 200)
  }
}

export async function handleSeatBots(req: Request) {
  try {
    const { id, count } = await readId(req)
    return json({ ok: true, seated: await seatBots(envFromProcess(), id, count) })
  } catch (e) {
    return json({ ok: false, error: String((e as Error)?.message ?? e).slice(0, 300) }, 200)
  }
}
