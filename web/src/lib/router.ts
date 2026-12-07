import { useEffect, useState } from "react"

/** Minimal hash router: #/lobby, #/table/12, #/verify/12. */
export function useRoute(): string[] {
  const [hash, setHash] = useState(() => window.location.hash)
  useEffect(() => {
    const onChange = () => {
      setHash(window.location.hash)
      window.scrollTo({ top: 0 })
    }
    window.addEventListener("hashchange", onChange)
    return () => window.removeEventListener("hashchange", onChange)
  }, [])
  return hash.replace(/^#\/?/, "").split("/").filter(Boolean)
}

export const go = (path: string) => {
  window.location.hash = `#/${path}`
}
