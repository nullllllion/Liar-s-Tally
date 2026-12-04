import { createRoot } from "react-dom/client"
import "@fontsource-variable/nunito/wght.css"
import "@fontsource-variable/fredoka/wght.css"
import "./index.css"
import { Providers } from "./providers.tsx"
import { App } from "./App.tsx"

// No StrictMode: its dev double-mount makes ZamaProvider dispose the SDK instance it then reuses.
createRoot(document.getElementById("root")!).render(
  <Providers>
    <App />
  </Providers>,
)
