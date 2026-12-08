import { Footer, Header } from "./components/Chrome.tsx"
import { useRoute } from "./lib/router.ts"
import { Landing } from "./pages/Landing.tsx"
import { Lobby } from "./pages/Lobby.tsx"
import { How } from "./pages/How.tsx"
import { TablePage } from "./pages/TablePage.tsx"
import { VerifyPage } from "./pages/Verify.tsx"

export function App() {
  const [page, arg] = useRoute()
  const id = arg && /^\d+$/.test(arg) ? BigInt(arg) : undefined
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="flex-1">
        {page === "lobby" && <Lobby />}
        {page === "how" && <How />}
        {page === "table" && id !== undefined && <TablePage id={id} />}
        {page === "verify" && id !== undefined && <VerifyPage id={id} />}
        {(!page || !["lobby", "how", "table", "verify"].includes(page)) && <Landing />}
      </main>
      <Footer />
    </div>
  )
}
