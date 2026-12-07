import type { ReactNode } from "react"
import { WagmiProvider, createConfig, http } from "wagmi"
import { injected, mock } from "wagmi/connectors"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { ZamaProvider } from "@zama-fhe/react-sdk"
import { createConfig as createZamaConfig } from "@zama-fhe/react-sdk/wagmi"
import { web } from "@zama-fhe/sdk/web"
import { cleartext } from "@zama-fhe/sdk"
import { net } from "./env.ts"

// Local development only: the hardhat node holds these unlocked public test accounts and signs for them.
const LOCAL_ACCOUNTS = ["0x70997970C51812dc3A010C7d01b50e0d17dc79C8"] as const

export const wagmiConfig = createConfig({
  chains: [net.viemChain],
  connectors: net.isLocal ? [mock({ accounts: LOCAL_ACCOUNTS, features: { reconnect: true } }), injected()] : [injected()],
  transports: { [net.viemChain.id]: http(net.rpcUrl) },
})

// Built once at module scope: ZamaProvider memoizes the SDK on this object.
const zamaConfig = createZamaConfig({
  chains: [net.fheChain],
  wagmiConfig,
  relayers: { [net.fheChain.id]: net.isLocal ? cleartext() : web() },
})

const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } })

// Order matters: wagmi, then TanStack Query, then Zama.
export function Providers({ children }: { children: ReactNode }) {
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <ZamaProvider config={zamaConfig}>{children}</ZamaProvider>
      </QueryClientProvider>
    </WagmiProvider>
  )
}
