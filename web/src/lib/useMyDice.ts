import { useDecryptValues, useGrantPermit, useHasPermit } from "@zama-fhe/react-sdk"
import type { Address, Hex } from "viem"
import { Phase } from "../config/network.ts"
import { GAME, TOKEN, useDiceHandles } from "./game.ts"

/** The viewer's own dice for this round: handles from the contract, faces (1..6) decrypted in this browser. */
export function useMyDice(id: bigint, round: number, phase: number, me?: Address) {
  const handles = useDiceHandles(id, me, round)
  const permit = useHasPermit({ contractAddresses: [GAME, TOKEN] })
  const grant = useGrantPermit()
  const hs = (handles.data ?? []) as readonly Hex[]
  const dec = useDecryptValues(
    hs.map((h) => ({ encryptedValue: h, contractAddress: GAME })),
    { enabled: !!permit.data && hs.length > 0 && phase >= Phase.Bidding },
  )
  const faces = hs.map((h) => (dec.data?.[h] === undefined ? undefined : Number(dec.data[h]) + 1))
  return {
    handles: hs,
    faces,
    hasPermit: !!permit.data,
    grantPermit: () => grant.mutate([GAME, TOKEN]),
    granting: grant.isPending,
    decrypting: dec.isFetching,
    error: dec.error,
  }
}
