// Player identity shared by the 2D interface and the 3D labels: one colour per seat, short names.

export const playerColor = (seat: number) => `var(--color-p${(seat % 6) + 1})`

export const BOT_NAMES = ["Ada", "Bo", "Cy", "Dee", "Eli"]

export const BOTS: string[] = (
  import.meta.env.VITE_BOT_ADDRESSES ??
  "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955,0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f,0xa0Ee7A142d267C1f36714E4a8F75612F20a79720"
)
  .split(",")
  .map((a: string) => a.trim().toLowerCase())

export const FACE_NAMES = ["", "ones", "twos", "threes", "fours", "fives", "sixes"]

/** "1 five", "3 fives". */
export const countOf = (quantity: number, face: number) => `${quantity} ${FACE_NAMES[face].replace(/s$/, quantity === 1 ? "" : "s")}`
