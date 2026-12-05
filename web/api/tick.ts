// Vercel function: advance a table by one step (bot move or proof submission).
import { handleTick } from "../server/http.ts"

export const config = { maxDuration: 60 }
export function POST(request: Request) {
  return handleTick(request)
}
