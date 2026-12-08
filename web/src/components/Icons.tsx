// A few inline icons, so they render the same on every platform (emoji do not).
const base = { width: 28, height: 28, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const

export const LockIcon = () => (
  <svg {...base} aria-hidden>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
)

export const EyeOffIcon = () => (
  <svg {...base} aria-hidden>
    <path d="M3 3l18 18" />
    <path d="M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a17 17 0 0 1-3.2 3.7M6.2 7.6C4.1 9.2 3 12 3 12s4 6 9 6a8.7 8.7 0 0 0 3.6-.8" />
    <path d="M9.9 10a3 3 0 0 0 4.1 4.1" />
  </svg>
)

export const ShieldCheckIcon = () => (
  <svg {...base} aria-hidden>
    <path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z" />
    <path d="M9 12l2 2 4-4" />
  </svg>
)
