// Dice and cups. Faces show pips and a numeral so they read without relying on colour.

const PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[28, 28], [50, 50], [72, 72]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[28, 26], [72, 26], [28, 50], [72, 50], [28, 74], [72, 74]],
}

export function Die({ face, size = 56, wild = false, roll = false, highlight = false }: { face: number; size?: number; wild?: boolean; roll?: boolean; highlight?: boolean }) {
  return (
    <div className={`relative ${roll ? "die-roll" : ""}`} style={{ width: size, height: size }} role="img" aria-label={`die showing ${face}${wild ? ", wild" : ""}`}>
      <svg viewBox="0 0 100 100" width={size} height={size}>
        <rect x="4" y="4" width="92" height="92" rx="18" fill={highlight ? "#fff1c7" : "#f7f3e8"} style={{ stroke: highlight ? "var(--color-accent)" : "#d8d0bd" }} strokeWidth={highlight ? 6 : 3} />
        {PIPS[face]?.map(([cx, cy], i) => <circle key={i} cx={cx} cy={cy} r="8.5" fill={face === 1 ? "#c0392b" : "#1d2420"} />)}
      </svg>
      <span className="absolute -bottom-1 -right-1 rounded-md bg-black/70 px-1 text-[10px] font-bold text-white">{face}</span>
      {wild && <span className="absolute -top-2 -left-2 rounded-full bg-accent px-1.5 text-[9px] font-black text-accent-ink">WILD</span>}
    </div>
  )
}

/** A die whose value nobody at the table can see. */
export function HiddenDie({ size = 40 }: { size?: number }) {
  return (
    <div style={{ width: size, height: size }} className="grid place-items-center rounded-xl border border-white/10 bg-white/5 text-white/40" aria-label="hidden die">
      <svg viewBox="0 0 24 24" width={size * 0.45} height={size * 0.45} fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="5" y="11" width="14" height="10" rx="2" />
        <path d="M8 11V8a4 4 0 0 1 8 0v3" />
      </svg>
    </div>
  )
}

type CupProps = { dice: number; label: string; color?: string; active?: boolean; eliminated?: boolean; shaking?: boolean }

export function Cup({ dice, label, color, active, eliminated, shaking }: CupProps) {
  return (
    <div className={`flex flex-col items-center gap-2 ${eliminated ? "opacity-40" : ""}`}>
      <div className={`relative rounded-full p-1 ${active ? "turn-ring" : ""}`}>
        <svg viewBox="0 0 100 100" width="76" height="76" className={shaking ? "cup-shake" : ""} aria-hidden>
          <path d="M18 22 L82 22 L72 88 Q50 96 28 88 Z" fill="#5a2e1c" stroke="#8b4a2c" strokeWidth="3" />
          <ellipse cx="50" cy="22" rx="32" ry="7" fill="#7a3f25" stroke="#a65b35" strokeWidth="3" />
          <path d="M30 40 L70 40" stroke="#7a3f25" strokeWidth="4" strokeLinecap="round" />
        </svg>
        <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-black/80 px-2 py-0.5 text-xs font-bold text-white">
          {eliminated ? "out" : `${dice} ${dice === 1 ? "die" : "dice"}`}
        </span>
      </div>
      <span className="flex max-w-28 items-center gap-1.5 truncate text-sm font-bold" title={label}>
        {color && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} />}
        {label}
      </span>
    </div>
  )
}
