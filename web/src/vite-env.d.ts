/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_CHAIN_ID?: string
  readonly VITE_RPC_URL?: string
  readonly VITE_API_BASE?: string
  readonly VITE_BOT_ADDRESSES?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
