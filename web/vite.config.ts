import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"

// COOP/COEP (multithreaded FHE encryption) stay off by default: they can break popup wallets, and the only
// in-browser encryption is the staked buy-in (about 9 s single-threaded, 4 s isolated). Set VITE_ISOLATE=1 to try.
const isolate = process.env.VITE_ISOLATE === "1"
const headers = isolate ? { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" } : {}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The SDK spawns workers and loads WASM by URL, which dependency pre-bundling would break.
  optimizeDeps: { exclude: ["@zama-fhe/sdk", "@zama-fhe/react-sdk"] },
  server: { headers, proxy: { "/api": "http://127.0.0.1:8787" } },
  preview: { headers },
  build: { target: "es2022", chunkSizeWarningLimit: 6000 },
})
