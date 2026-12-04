// One place that knows which chain we are on. Shared by the browser app and the server-side bots.
import { defineChain, type Address, type Chain } from "viem"
import { sepolia as viemSepolia } from "viem/chains"
import { sepolia as fheSepolia, hardhat as fheHardhat, type FheChain } from "@zama-fhe/sdk/chains"
import deployments from "./deployments.json" with { type: "json" }

export const SEPOLIA_ID = 11155111
export const LOCAL_ID = 31337

export type Deployment = {
  chainId: number
  game: Address
  token: Address
  underlying: Address
  faucet: Address
  deployBlock: number
}

// SDK 3.7.1's hardhat preset does not match the EIP-712 domain of the 0.13 hardhat plugin's local KMS.
// Values read with eip712Domain() on the local stack.
const LOCAL_DOMAIN_FIX = {
  gatewayChainId: 100733346448153,
  verifyingContractAddressDecryption: "0xEaaA2FC6BC259dF015Aa7Dc8e59e0B67df622721",
  verifyingContractAddressInputVerification: "0x6189F6c0c3E40B4a3c72ec86262295D78d845297",
} as const

const localChain = defineChain({
  id: LOCAL_ID,
  name: "Local FHEVM",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["http://127.0.0.1:8545"] } },
})

export type Network = {
  chainId: number
  isLocal: boolean
  viemChain: Chain
  fheChain: FheChain
  rpcUrl: string
  deployment: Deployment | undefined
  explorer: string | undefined
}

export function networkFor(chainId: number, rpcUrl?: string): Network {
  const all = deployments as Record<string, Deployment>
  if (chainId === LOCAL_ID) {
    const url = rpcUrl ?? "http://127.0.0.1:8545"
    return {
      chainId,
      isLocal: true,
      viemChain: localChain,
      fheChain: { ...fheHardhat, ...LOCAL_DOMAIN_FIX, network: url },
      rpcUrl: url,
      deployment: all[String(chainId)],
      explorer: undefined,
    }
  }
  const url = rpcUrl ?? fheSepolia.network
  return {
    chainId: SEPOLIA_ID,
    isLocal: false,
    viemChain: viemSepolia,
    fheChain: { ...fheSepolia, network: url },
    rpcUrl: url,
    deployment: all[String(SEPOLIA_ID)],
    explorer: "https://sepolia.etherscan.io",
  }
}

export const Phase = { None: 0, Open: 1, PaymentCheck: 2, Bidding: 3, Revealing: 4, Finished: 5, Cancelled: 6 } as const
export const PHASE_NAMES = ["None", "Open", "Checking payments", "Bidding", "Revealing", "Finished", "Cancelled"]
export const ZERO_HANDLE = "0x0000000000000000000000000000000000000000000000000000000000000000"
