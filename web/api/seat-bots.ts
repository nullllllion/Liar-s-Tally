// Vercel function: seat house bots at an open table.
import { handleSeatBots } from "../server/http.ts"

export const config = { maxDuration: 60 }
export function POST(request: Request) {
  return handleSeatBots(request)
}
