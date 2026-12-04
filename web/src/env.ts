import { networkFor } from "./config/network.ts"

export const net = networkFor(Number(import.meta.env.VITE_CHAIN_ID ?? 11155111), import.meta.env.VITE_RPC_URL || undefined)
export const API_BASE: string = import.meta.env.VITE_API_BASE ?? "/api"
export const deployment = net.deployment
